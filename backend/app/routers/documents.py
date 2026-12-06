"""Document upload, status polling, listing, pages, extraction, and message history endpoints."""

import logging
import re
from pathlib import Path
from typing import Dict, Tuple
from uuid import UUID, uuid4

from fastapi import APIRouter, BackgroundTasks, Depends, File, HTTPException, Query, UploadFile, status
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse

from app.config import Settings, get_settings
from app.schemas import (
    AssociationItem,
    BoundingBox,
    ChatMessageItem,
    ChatMessagesResponse,
    DetectionItem,
    DocumentListResponse,
    DocumentResponse,
    DocumentStatus,
    DocumentStatusResponse,
    ExtractionResponse,
    OcrTextItem,
    PageInfoResponse,
)
from app.services.pipeline import process_uploaded_document
from app.services.storage import (
    StorageServiceError,
    SupabaseNotConfiguredError,
    SupabaseService,
    get_supabase_service,
)

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/documents", tags=["documents"])

ALLOWED_EXTENSIONS: Dict[str, Tuple[str, str]] = {
    ".pdf": ("pdf", "application/pdf"),
    ".jpg": ("jpg", "image/jpeg"),
    ".jpeg": ("jpg", "image/jpeg"),
    ".png": ("png", "image/png"),
}


def _sanitize_filename(filename: str) -> str:
    """Keep only safe filename characters and preserve extension."""
    base = Path(filename or "drawing").name
    sanitized = re.sub(r"[^A-Za-z0-9._-]", "_", base).strip("._")
    return sanitized or "drawing"


def _validate_file_signature(file_type: str, data: bytes) -> bool:
    """Verify file magic bytes match the declared extension."""
    if file_type == "pdf":
        return data.startswith(b"%PDF-")
    if file_type == "png":
        return data.startswith(b"\x89PNG\r\n\x1a\n")
    if file_type == "jpg":
        return data.startswith(b"\xff\xd8\xff")
    return False


def _handle_storage_error(exc: Exception) -> HTTPException:
    """Map service exceptions to clear HTTP responses."""
    if isinstance(exc, SupabaseNotConfiguredError):
        return HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(exc),
        )
    if isinstance(exc, StorageServiceError):
        return HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=str(exc),
        )
    return HTTPException(
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        detail="An unexpected server error occurred.",
    )


def _to_document_response(
    row: dict,
    original_file_url: str | None = None,
) -> DocumentResponse:
    """Convert a database row dictionary to DocumentResponse."""
    return DocumentResponse(
        id=row["id"],
        filename=row["filename"],
        original_filename=row["original_filename"],
        file_type=row["file_type"],
        mime_type=row["mime_type"],
        file_size_bytes=row["file_size_bytes"],
        storage_bucket=row["storage_bucket"],
        storage_path=row["storage_path"],
        status=DocumentStatus(row["status"]),
        status_message=row.get("status_message"),
        error_message=row.get("error_message"),
        page_count=row.get("page_count", 0),
        created_at=row["created_at"],
        updated_at=row["updated_at"],
        original_file_url=original_file_url,
    )


@router.post(
    "",
    response_model=DocumentResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Upload an engineering drawing (PDF, JPG, or PNG) and start processing",
)
async def upload_document(
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    settings: Settings = Depends(get_settings),
    storage: SupabaseService = Depends(get_supabase_service),
) -> DocumentResponse:
    """Validate upload, save original to Supabase Storage, create DB record, and queue processing."""
    if not file.filename:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Missing filename on uploaded file.",
        )

    ext = Path(file.filename).suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Unsupported file type. Allowed formats: PDF, JPG, PNG.",
        )

    file_type, canonical_mime = ALLOWED_EXTENSIONS[ext]
    file_bytes = await file.read()
    file_size = len(file_bytes)

    if file_size == 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Uploaded file is empty.",
        )

    if file_size > settings.max_upload_size_bytes:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=f"File exceeds maximum allowed size of {settings.max_upload_size_mb} MB.",
        )

    if not _validate_file_signature(file_type, file_bytes):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"File content does not match a valid {file_type.upper()} file.",
        )

    document_id = uuid4()
    safe_name = _sanitize_filename(file.filename)
    storage_path = f"{document_id}/{safe_name}"

    try:
        await run_in_threadpool(storage.ensure_bucket_exists)
        await run_in_threadpool(
            storage.upload_original_file,
            storage_path,
            file_bytes,
            canonical_mime,
        )
    except (SupabaseNotConfiguredError, StorageServiceError) as exc:
        raise _handle_storage_error(exc) from exc

    record = {
        "id": str(document_id),
        "filename": safe_name,
        "original_filename": file.filename,
        "file_type": file_type,
        "mime_type": canonical_mime,
        "file_size_bytes": file_size,
        "storage_bucket": settings.supabase_storage_bucket,
        "storage_path": storage_path,
        "status": DocumentStatus.UPLOADING.value,
        "status_message": "Original file uploaded. Queuing processing pipeline.",
        "page_count": 0,
    }

    try:
        created = await run_in_threadpool(storage.create_document, record)
    except (SupabaseNotConfiguredError, StorageServiceError) as exc:
        # Roll back uploaded storage object so we do not leave orphan files
        await run_in_threadpool(storage.delete_original_file, storage_path)
        raise _handle_storage_error(exc) from exc

    signed_url = await run_in_threadpool(storage.create_signed_url, storage_path)
    background_tasks.add_task(
        process_uploaded_document,
        str(document_id),
        storage,
        file_bytes,
        file_type,
        settings,
    )
    logger.info("Document %s uploaded (%s, %d bytes)", document_id, file_type, file_size)

    return _to_document_response(created, original_file_url=signed_url)


@router.get(
    "",
    response_model=DocumentListResponse,
    summary="List uploaded engineering drawings",
)
async def list_documents(
    storage: SupabaseService = Depends(get_supabase_service),
) -> DocumentListResponse:
    """Return all uploaded documents sorted newest first."""
    try:
        rows = await run_in_threadpool(storage.list_documents)
    except (SupabaseNotConfiguredError, StorageServiceError) as exc:
        raise _handle_storage_error(exc) from exc

    docs = [_to_document_response(row) for row in rows]
    return DocumentListResponse(documents=docs, total=len(docs))


@router.get(
    "/{document_id}",
    response_model=DocumentResponse,
    summary="Get a single document's metadata and status",
)
async def get_document_detail(
    document_id: UUID,
    storage: SupabaseService = Depends(get_supabase_service),
) -> DocumentResponse:
    """Return metadata and current processing status for a single document."""
    try:
        row = await run_in_threadpool(storage.get_document, str(document_id))
    except (SupabaseNotConfiguredError, StorageServiceError) as exc:
        raise _handle_storage_error(exc) from exc

    if not row:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Document {document_id} not found.",
        )

    signed_url = await run_in_threadpool(storage.create_signed_url, row["storage_path"])
    return _to_document_response(row, original_file_url=signed_url)


@router.get(
    "/{document_id}/status",
    response_model=DocumentStatusResponse,
    summary="Get processing status for a document",
)
async def get_document_status(
    document_id: UUID,
    storage: SupabaseService = Depends(get_supabase_service),
) -> DocumentStatusResponse:
    """Return current processing status and page count for a document."""
    try:
        row = await run_in_threadpool(storage.get_document, str(document_id))
    except (SupabaseNotConfiguredError, StorageServiceError) as exc:
        raise _handle_storage_error(exc) from exc

    if not row:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Document {document_id} not found.",
        )

    return DocumentStatusResponse(
        id=row["id"],
        status=DocumentStatus(row["status"]),
        status_message=row.get("status_message"),
        error_message=row.get("error_message"),
        page_count=row.get("page_count", 0),
        updated_at=row["updated_at"],
    )


@router.get(
    "/{document_id}/pages/{page_number}",
    response_model=PageInfoResponse,
    summary="Get page image URL for a processed document page",
)
async def get_document_page(
    document_id: UUID,
    page_number: int,
    storage: SupabaseService = Depends(get_supabase_service),
) -> PageInfoResponse:
    """Return the image URL and dimensions for a specific page (available after Phase 2)."""
    if page_number < 1:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Page number must be 1 or greater.",
        )

    try:
        doc = await run_in_threadpool(storage.get_document, str(document_id))
        if not doc:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Document {document_id} not found.",
            )
        page = await run_in_threadpool(storage.get_page, str(document_id), page_number)
    except HTTPException:
        raise
    except (SupabaseNotConfiguredError, StorageServiceError) as exc:
        raise _handle_storage_error(exc) from exc

    if not page:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Page {page_number} for document {document_id} was not found.",
        )

    image_url = f"/api/documents/{document_id}/pages/{page_number}/image"
    return PageInfoResponse(
        document_id=document_id,
        page_number=page_number,
        image_url=image_url,
        width=page.get("width"),
        height=page.get("height"),
    )


@router.get(
    "/{document_id}/pages/{page_number}/image",
    summary="Serve the rendered or preprocessed PNG image for a document page",
)
async def get_document_page_image(
    document_id: UUID,
    page_number: int,
    variant: str = Query("raw", pattern="^(raw|preprocessed)$"),
    storage: SupabaseService = Depends(get_supabase_service),
) -> FileResponse:
    """Stream the raw or OpenCV-preprocessed PNG image for a document page."""
    if page_number < 1:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Page number must be 1 or greater.",
        )

    try:
        page = await run_in_threadpool(storage.get_page, str(document_id), page_number)
    except (SupabaseNotConfiguredError, StorageServiceError) as exc:
        raise _handle_storage_error(exc) from exc

    if not page:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Page {page_number} for document {document_id} does not exist.",
        )

    path_key = "preprocessed_image_path" if variant == "preprocessed" else "raw_image_path"
    image_path_str = page.get(path_key)
    if not image_path_str or not Path(image_path_str).is_file():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Page image file ({variant}) not found on disk. Try reprocessing the document.",
        )

    return FileResponse(
        path=image_path_str,
        media_type="image/png",
        filename=f"{document_id}_page_{page_number}_{variant}.png",
    )


@router.post(
    "/{document_id}/reprocess",
    response_model=DocumentStatusResponse,
    summary="Re-run conversion, preprocessing, and OCR on an existing document",
)
async def reprocess_document(
    document_id: UUID,
    background_tasks: BackgroundTasks,
    settings: Settings = Depends(get_settings),
    storage: SupabaseService = Depends(get_supabase_service),
) -> DocumentStatusResponse:
    """Download original from Supabase Storage and queue processing pipeline."""
    try:
        doc = await run_in_threadpool(storage.get_document, str(document_id))
        if not doc:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Document {document_id} not found.",
            )
        updated = await run_in_threadpool(
            storage.update_document,
            str(document_id),
            {
                "status": DocumentStatus.UPLOADING.value,
                "status_message": "Reprocessing queued...",
                "error_message": None,
            },
        )
    except HTTPException:
        raise
    except (SupabaseNotConfiguredError, StorageServiceError) as exc:
        raise _handle_storage_error(exc) from exc

    background_tasks.add_task(
        process_uploaded_document,
        str(document_id),
        storage,
        None,
        None,
        settings,
    )
    return DocumentStatusResponse(
        id=updated["id"],
        status=DocumentStatus(updated["status"]),
        status_message=updated.get("status_message"),
        error_message=updated.get("error_message"),
        page_count=updated.get("page_count", 0),
        updated_at=updated["updated_at"],
    )


@router.get(
    "/{document_id}/extraction",
    response_model=ExtractionResponse,
    summary="Get extracted detections, OCR text, and associations for a document",
)
async def get_document_extraction(
    document_id: UUID,
    storage: SupabaseService = Depends(get_supabase_service),
) -> ExtractionResponse:
    """Return stored YOLO detections, PaddleOCR texts, and label associations."""
    try:
        doc = await run_in_threadpool(storage.get_document, str(document_id))
        if not doc:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Document {document_id} not found.",
            )
        data = await run_in_threadpool(storage.get_extraction, str(document_id))
    except HTTPException:
        raise
    except (SupabaseNotConfiguredError, StorageServiceError) as exc:
        raise _handle_storage_error(exc) from exc

    detections = [
        DetectionItem(
            id=d["id"],
            document_id=d["document_id"],
            page_number=d["page_number"],
            label=d["label"],
            confidence=d["confidence"],
            bbox=BoundingBox(
                x1=d["bbox_x1"],
                y1=d["bbox_y1"],
                x2=d["bbox_x2"],
                y2=d["bbox_y2"],
            ),
            model_name=d.get("model_name"),
        )
        for d in data["detections"]
    ]
    ocr_texts = [
        OcrTextItem(
            id=o["id"],
            document_id=o["document_id"],
            page_number=o["page_number"],
            text=o["text"],
            confidence=o["confidence"],
            bbox=BoundingBox(
                x1=o["bbox_x1"],
                y1=o["bbox_y1"],
                x2=o["bbox_x2"],
                y2=o["bbox_y2"],
            ),
            polygon=o.get("polygon"),
        )
        for o in data["ocr_texts"]
    ]
    associations = [
        AssociationItem(
            id=a["id"],
            document_id=a["document_id"],
            page_number=a["page_number"],
            detection_id=a["detection_id"],
            ocr_text_id=a["ocr_text_id"],
            distance=a["distance"],
            confidence=a["confidence"],
        )
        for a in data["associations"]
    ]

    return ExtractionResponse(
        document_id=document_id,
        detections=detections,
        ocr_texts=ocr_texts,
        associations=associations,
    )


@router.get(
    "/{document_id}/messages",
    response_model=ChatMessagesResponse,
    summary="Get persisted chat history for a document",
)
async def get_document_messages(
    document_id: UUID,
    storage: SupabaseService = Depends(get_supabase_service),
) -> ChatMessagesResponse:
    """Return all chat messages saved for a document."""
    try:
        doc = await run_in_threadpool(storage.get_document, str(document_id))
        if not doc:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Document {document_id} not found.",
            )
        rows = await run_in_threadpool(storage.get_messages, str(document_id))
    except HTTPException:
        raise
    except (SupabaseNotConfiguredError, StorageServiceError) as exc:
        raise _handle_storage_error(exc) from exc

    messages = [
        ChatMessageItem(
            id=m["id"],
            document_id=m["document_id"],
            role=m["role"],
            content=m["content"],
            evidence=m.get("evidence") or [],
            highlight_boxes=m.get("highlight_boxes") or [],
            is_uncertain=m.get("is_uncertain", False),
            created_at=m["created_at"],
        )
        for m in rows
    ]
    return ChatMessagesResponse(document_id=document_id, messages=messages)

