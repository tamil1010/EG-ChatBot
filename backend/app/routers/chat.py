"""Chat Q&A endpoint using RAG retrieval + Vision Language Model (Phase 5)."""

import logging
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.concurrency import run_in_threadpool

from app.config import Settings, get_settings
from app.schemas import (
    BoundingBox,
    ChatRequest,
    ChatResponse,
    DocumentStatus,
    EvidenceItem,
    HighlightBox,
)
from app.services.rag import retrieve_drawing_context
from app.services.storage import (
    StorageServiceError,
    SupabaseNotConfiguredError,
    SupabaseService,
    get_supabase_service,
)
from app.services.vlm import (
    VlmNotConfiguredError,
    VlmServiceError,
    answer_with_vlm,
)

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/chat", tags=["chat"])


@router.post(
    "",
    response_model=ChatResponse,
    summary="Ask a natural-language question about an uploaded drawing",
)
async def ask_drawing_question(
    payload: ChatRequest,
    settings: Settings = Depends(get_settings),
    storage: SupabaseService = Depends(get_supabase_service),
) -> ChatResponse:
    """Retrieve drawing evidence + page image, query VLM, and save chat history."""
    doc_id = str(payload.document_id)
    question = payload.question.strip()
    if not question:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Question cannot be empty.",
        )

    try:
        doc = await run_in_threadpool(storage.get_document, doc_id)
    except SupabaseNotConfiguredError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc
    except StorageServiceError as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc)) from exc

    if not doc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Document {payload.document_id} not found.",
        )

    if doc["status"] != DocumentStatus.READY.value:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                f"Document is not ready for questions yet (current status: {doc['status']}). "
                "Please wait for processing to finish or reprocess the drawing."
            ),
        )

    try:
        context = await run_in_threadpool(
            retrieve_drawing_context,
            doc_id,
            question,
            storage,
            payload.page_number,
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    except StorageServiceError as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc)) from exc

    try:
        vlm_result = await run_in_threadpool(
            answer_with_vlm,
            question,
            context["page_image_path"],
            context,
            settings,
        )
    except VlmNotConfiguredError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc
    except FileNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"{exc}. Try reprocessing the drawing.",
        ) from exc
    except VlmServiceError as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc)) from exc

    # Persist both user prompt and assistant grounded answer to PostgreSQL
    try:
        await run_in_threadpool(
            storage.create_chat_message,
            {
                "id": str(uuid4()),
                "document_id": doc_id,
                "role": "user",
                "content": question,
                "evidence": [],
                "highlight_boxes": [],
                "is_uncertain": False,
            },
        )
        assistant_row = await run_in_threadpool(
            storage.create_chat_message,
            {
                "id": str(uuid4()),
                "document_id": doc_id,
                "role": "assistant",
                "content": vlm_result["answer"],
                "evidence": vlm_result["evidence"],
                "highlight_boxes": vlm_result["highlight_boxes"],
                "is_uncertain": vlm_result["is_uncertain"],
            },
        )
    except StorageServiceError as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc)) from exc

    evidence_models = [
        EvidenceItem(
            kind=ev["kind"],
            id=ev.get("id"),
            page_number=ev.get("page_number", 1),
            label=ev["label"],
            confidence=ev.get("confidence"),
            bbox=BoundingBox(**ev["bbox"]) if ev.get("bbox") else None,
        )
        for ev in vlm_result["evidence"]
    ]
    highlight_models = [
        HighlightBox(
            page_number=hb.get("page_number", 1),
            kind=hb["kind"],
            label=hb["label"],
            bbox=BoundingBox(**hb["bbox"]),
        )
        for hb in vlm_result["highlight_boxes"]
    ]

    return ChatResponse(
        message_id=assistant_row["id"],
        document_id=payload.document_id,
        question=question,
        answer=vlm_result["answer"],
        is_uncertain=vlm_result["is_uncertain"],
        evidence=evidence_models,
        highlight_boxes=highlight_models,
        created_at=assistant_row["created_at"],
    )
