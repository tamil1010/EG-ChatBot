"""Background processing pipeline orchestrator for uploaded drawings."""

import logging
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from app.config import Settings, get_settings
from app.schemas import DocumentStatus
from app.services.association import associate_detections_with_ocr
from app.services.detector import get_detector
from app.services.ocr import extract_text_from_image
from app.services.pdf import render_document_pages
from app.services.preprocess import preprocess_page_image
from app.services.storage import SupabaseService

logger = logging.getLogger(__name__)


def process_uploaded_document(
    document_id: str,
    storage_service: SupabaseService,
    file_bytes: Optional[bytes] = None,
    file_type: Optional[str] = None,
    settings: Optional[Settings] = None,
) -> None:
    """
    Run background processing for an uploaded drawing:
      Phase 2: PDF-to-image conversion (PyMuPDF) & OpenCV preprocessing
      Phase 4: YOLO component detection (pluggable weights)
      Phase 3: PaddleOCR text extraction
      Phase 4: Bounding-box label association & PostgreSQL storage
      (Phase 5 adds RAG + VLM question answering.)
    """
    cfg = settings or get_settings()
    logger.info("Background processing started for document %s", document_id)

    try:
        if file_bytes is None or file_type is None:
            doc = storage_service.get_document(document_id)
            if not doc:
                raise ValueError(f"Document {document_id} not found.")
            file_type = doc["file_type"]
            file_bytes = storage_service.download_original_file(doc["storage_path"])

        # Step 1 (Phase 2): Convert PDF pages or normalize image
        storage_service.update_document(
            document_id,
            {
                "status": DocumentStatus.CONVERTING.value,
                "status_message": (
                    "Converting PDF pages to images with PyMuPDF..."
                    if file_type.lower() == "pdf"
                    else "Preparing image page for preprocessing..."
                ),
                "error_message": None,
            },
        )
        doc_dir = Path(cfg.resolved_processed_dir) / document_id
        rendered_pages = render_document_pages(
            file_bytes=file_bytes,
            file_type=file_type,
            output_dir=doc_dir,
            dpi=200,
        )

        # Step 2 (Phase 2): OpenCV preprocessing per page
        storage_service.update_document(
            document_id,
            {
                "status": DocumentStatus.PREPROCESSING.value,
                "status_message": (
                    f"Preprocessing {len(rendered_pages)} page(s) with OpenCV "
                    "(grayscale, denoising, CLAHE contrast, thresholding)..."
                ),
            },
        )
        page_records: List[Dict[str, Any]] = []
        low_quality_pages: List[int] = []

        for page in rendered_pages:
            page_num = page["page_number"]
            preprocessed_path = doc_dir / f"page_{page_num}_preprocessed.png"
            prep_info = preprocess_page_image(
                input_path=page["raw_image_path"],
                output_path=str(preprocessed_path),
            )
            if prep_info.get("is_low_quality"):
                low_quality_pages.append(page_num)

            page_records.append(
                {
                    "document_id": document_id,
                    "page_number": page_num,
                    "raw_image_path": page["raw_image_path"],
                    "preprocessed_image_path": prep_info["output_path"],
                    "width": page["width"],
                    "height": page["height"],
                }
            )

        saved_pages = storage_service.upsert_pages(document_id, page_records)
        storage_service.update_document(
            document_id,
            {"page_count": len(saved_pages)},
        )

        # Step 3 (Phase 4): Pluggable YOLO component detection per page
        storage_service.update_document(
            document_id,
            {
                "status": DocumentStatus.DETECTING.value,
                "status_message": (
                    f"Detecting components with YOLO across {len(saved_pages)} page(s)..."
                ),
            },
        )

        detector = get_detector(
            weights_path=str(cfg.resolved_yolo_weights_path),
            fallback_weights=cfg.yolo_fallback_weights,
        )
        detection_records: List[Dict[str, Any]] = []
        page_dimensions: Dict[int, Tuple[int, int]] = {}

        for saved_page in saved_pages:
            page_num = saved_page["page_number"]
            page_id = saved_page["id"]
            if saved_page.get("width") and saved_page.get("height"):
                page_dimensions[page_num] = (
                    int(saved_page["width"]),
                    int(saved_page["height"]),
                )

            # Run YOLO on the normalized raw RGB page image (matches Colab training)
            det_input = saved_page.get("raw_image_path") or saved_page["preprocessed_image_path"]
            detected = detector.detect(
                image_path=det_input,
                conf_threshold=cfg.yolo_confidence_threshold,
                iou_threshold=cfg.yolo_iou_threshold,
            )
            for item in detected:
                detection_records.append(
                    {
                        "document_id": document_id,
                        "page_id": page_id,
                        "page_number": page_num,
                        "label": item["label"],
                        "confidence": item["confidence"],
                        "bbox_x1": item["bbox_x1"],
                        "bbox_y1": item["bbox_y1"],
                        "bbox_x2": item["bbox_x2"],
                        "bbox_y2": item["bbox_y2"],
                        "model_name": item.get("model_name"),
                    }
                )

        saved_detections = storage_service.replace_detections(document_id, detection_records)

        # Step 4 (Phase 3): PaddleOCR text extraction per page
        storage_service.update_document(
            document_id,
            {
                "status": DocumentStatus.READING_TEXT.value,
                "status_message": (
                    f"Extracting text with PaddleOCR across {len(saved_pages)} page(s)..."
                ),
            },
        )

        ocr_records: List[Dict[str, Any]] = []
        for saved_page in saved_pages:
            page_num = saved_page["page_number"]
            page_id = saved_page["id"]
            pre_path = saved_page["preprocessed_image_path"]
            raw_path = saved_page["raw_image_path"]

            extracted = extract_text_from_image(
                image_path=pre_path,
                fallback_image_path=raw_path,
                lang=cfg.ocr_lang,
                use_angle_cls=cfg.ocr_use_angle_cls,
            )
            for item in extracted:
                ocr_records.append(
                    {
                        "document_id": document_id,
                        "page_id": page_id,
                        "page_number": page_num,
                        "text": item["text"],
                        "confidence": item["confidence"],
                        "bbox_x1": item["bbox_x1"],
                        "bbox_y1": item["bbox_y1"],
                        "bbox_x2": item["bbox_x2"],
                        "bbox_y2": item["bbox_y2"],
                        "polygon": item.get("polygon"),
                    }
                )

        saved_ocr_texts = storage_service.replace_ocr_texts(document_id, ocr_records)

        # Step 5 (Phase 4): Link each detected component to its nearest OCR label
        storage_service.update_document(
            document_id,
            {
                "status": DocumentStatus.ASSOCIATING.value,
                "status_message": "Linking detected components to nearest OCR labels...",
            },
        )
        association_records = associate_detections_with_ocr(
            detections=saved_detections,
            ocr_texts=saved_ocr_texts,
            page_dimensions=page_dimensions,
        )
        saved_associations = storage_service.replace_associations(
            document_id, association_records
        )

        quality_note = (
            f" Warning: low sharpness on page(s) {low_quality_pages}."
            if low_quality_pages
            else ""
        )
        det_note = f"Detected {len(saved_detections)} component(s) ({detector.model_name})"
        ocr_note = (
            f"extracted {len(saved_ocr_texts)} text snippet(s)"
            if saved_ocr_texts
            else "no readable text detected"
        )
        assoc_note = f"linked {len(saved_associations)} label(s)"

        storage_service.update_document(
            document_id,
            {
                "status": DocumentStatus.READY.value,
                "page_count": len(saved_pages),
                "status_message": (
                    f"Processed {len(saved_pages)} page(s). {det_note}, {ocr_note}, {assoc_note}."
                    f"{quality_note} Ready for questions."
                ),
            },
        )
        logger.info(
            "Pipeline completed for document %s (%d pages, %d detections, %d OCR items, %d associations)",
            document_id,
            len(saved_pages),
            len(saved_detections),
            len(saved_ocr_texts),
            len(saved_associations),
        )
    except Exception as exc:
        logger.exception("Background processing failed for document %s: %s", document_id, exc)
        try:
            storage_service.update_document(
                document_id,
                {
                    "status": DocumentStatus.FAILED.value,
                    "status_message": "Processing failed.",
                    "error_message": str(exc),
                },
            )
        except Exception:
            logger.exception("Could not record failure status for document %s", document_id)
