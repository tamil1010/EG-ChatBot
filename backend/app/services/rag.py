"""RAG retrieval service over stored drawing pages, detections, OCR text, and associations (Phase 5)."""

import logging
import re
from typing import Any, Dict, List, Optional, Set

from app.services.storage import SupabaseService

logger = logging.getLogger(__name__)

_STOPWORDS: Set[str] = {
    "a", "an", "and", "are", "as", "at", "be", "by", "can", "do", "does",
    "for", "from", "how", "i", "in", "is", "it", "list", "many", "me", "of",
    "on", "or", "show", "tell", "that", "the", "there", "this", "to", "what",
    "where", "which", "who", "with",
}


def _tokenize(text: str) -> Set[str]:
    """Extract normalized alphanumeric/engineering tokens from a query or label."""
    raw_tokens = re.findall(r"[A-Za-z0-9Øø°._-]+", text.lower())
    tokens: Set[str] = set()
    for tok in raw_tokens:
        if len(tok) >= 2 and tok not in _STOPWORDS:
            tokens.add(tok)
            # Also index split parts of tag IDs like "P-101" -> "p", "101"
            for part in re.split(r"[-_./]", tok):
                if len(part) >= 2 and part not in _STOPWORDS:
                    tokens.add(part)
    return tokens


def _score_text_match(query_tokens: Set[str], query_lower: str, candidate: str) -> float:
    """Compute lexical relevance score between the user question and a candidate string."""
    if not candidate:
        return 0.0
    cand_lower = candidate.lower()
    if cand_lower in query_lower or any(t in cand_lower for t in query_tokens if len(t) >= 3):
        base = 2.0
    else:
        base = 0.0
    cand_tokens = _tokenize(candidate)
    overlap = len(query_tokens & cand_tokens)
    return base + float(overlap)


def retrieve_drawing_context(
    document_id: str,
    question: str,
    storage_service: SupabaseService,
    page_number: Optional[int] = None,
    max_items_per_type: int = 40,
) -> Dict[str, Any]:
    """
    Retrieve the most relevant page image plus stored detections, OCR text,
    and component-label associations for a document.

    Assigns deterministic reference IDs (`DET-1`, `OCR-1`, `ASSOC-1`) so the VLM
    can cite exact evidence items whose bounding boxes are resolved deterministically.
    """
    pages = storage_service.list_pages(document_id)
    if not pages:
        raise ValueError(
            f"No processed pages found for document {document_id}. "
            "Ensure processing completed before asking questions."
        )

    extraction = storage_service.get_extraction(document_id)
    detections = extraction.get("detections", [])
    ocr_texts = extraction.get("ocr_texts", [])
    associations = extraction.get("associations", [])

    query_tokens = _tokenize(question)
    query_lower = question.lower()

    # Map detections and OCR items by ID for association joins
    det_by_id = {str(d["id"]): d for d in detections}
    ocr_by_id = {str(o["id"]): o for o in ocr_texts}

    # Score each page to pick the best target page image when page_number isn't forced
    page_scores: Dict[int, float] = {int(p["page_number"]): 0.0 for p in pages}

    for det in detections:
        pno = int(det.get("page_number", 1))
        score = _score_text_match(query_tokens, query_lower, str(det.get("label", "")))
        page_scores[pno] = page_scores.get(pno, 0.0) + score + 0.1

    for ocr in ocr_texts:
        pno = int(ocr.get("page_number", 1))
        score = _score_text_match(query_tokens, query_lower, str(ocr.get("text", "")))
        page_scores[pno] = page_scores.get(pno, 0.0) + score + 0.05

    if page_number is not None:
        target_page = next(
            (p for p in pages if int(p["page_number"]) == page_number),
            None,
        )
        if target_page is None:
            raise ValueError(
                f"Requested page {page_number} does not exist on document {document_id}."
            )
    else:
        best_page_num = max(page_scores, key=lambda pno: (page_scores[pno], -pno))
        target_page = next(
            p for p in pages if int(p["page_number"]) == best_page_num
        )

    target_page_num = int(target_page["page_number"])

    # Rank detections (prioritize target page + lexical match + confidence)
    def _rank_det(d: Dict[str, Any]) -> tuple:
        pno = int(d.get("page_number", 1))
        same_page = 1 if pno == target_page_num else 0
        lex = _score_text_match(query_tokens, query_lower, str(d.get("label", "")))
        return (same_page, lex, float(d.get("confidence", 0.0)))

    def _rank_ocr(o: Dict[str, Any]) -> tuple:
        pno = int(o.get("page_number", 1))
        same_page = 1 if pno == target_page_num else 0
        lex = _score_text_match(query_tokens, query_lower, str(o.get("text", "")))
        return (same_page, lex, float(o.get("confidence", 0.0)))

    ranked_detections = sorted(detections, key=_rank_det, reverse=True)[:max_items_per_type]
    ranked_ocr_texts = sorted(ocr_texts, key=_rank_ocr, reverse=True)[:max_items_per_type]

    # Build deterministic reference table for citation resolution
    evidence_catalog: Dict[str, Dict[str, Any]] = {}
    detection_lines: List[str] = []
    ocr_lines: List[str] = []
    association_lines: List[str] = []

    det_ref_by_id: Dict[str, str] = {}
    ocr_ref_by_id: Dict[str, str] = {}

    for idx, det in enumerate(ranked_detections, start=1):
        ref_id = f"DET-{idx}"
        det_id = str(det["id"])
        det_ref_by_id[det_id] = ref_id
        bbox = {
            "x1": float(det["bbox_x1"]),
            "y1": float(det["bbox_y1"]),
            "x2": float(det["bbox_x2"]),
            "y2": float(det["bbox_y2"]),
        }
        evidence_catalog[ref_id] = {
            "kind": "detection",
            "id": det_id,
            "page_number": int(det["page_number"]),
            "label": str(det["label"]),
            "confidence": float(det["confidence"]),
            "bbox": bbox,
        }
        detection_lines.append(
            f"- [{ref_id}] page={det['page_number']} class=\"{det['label']}\" "
            f"conf={float(det['confidence']):.2f} "
            f"bbox=({bbox['x1']:.0f},{bbox['y1']:.0f},{bbox['x2']:.0f},{bbox['y2']:.0f})"
        )

    for idx, ocr in enumerate(ranked_ocr_texts, start=1):
        ref_id = f"OCR-{idx}"
        ocr_id = str(ocr["id"])
        ocr_ref_by_id[ocr_id] = ref_id
        bbox = {
            "x1": float(ocr["bbox_x1"]),
            "y1": float(ocr["bbox_y1"]),
            "x2": float(ocr["bbox_x2"]),
            "y2": float(ocr["bbox_y2"]),
        }
        evidence_catalog[ref_id] = {
            "kind": "ocr",
            "id": ocr_id,
            "page_number": int(ocr["page_number"]),
            "label": str(ocr["text"]),
            "confidence": float(ocr["confidence"]),
            "bbox": bbox,
        }
        ocr_lines.append(
            f"- [{ref_id}] page={ocr['page_number']} text=\"{ocr['text']}\" "
            f"conf={float(ocr['confidence']):.2f} "
            f"bbox=({bbox['x1']:.0f},{bbox['y1']:.0f},{bbox['x2']:.0f},{bbox['y2']:.0f})"
        )

    for idx, assoc in enumerate(associations, start=1):
        det_id = str(assoc["detection_id"])
        ocr_id = str(assoc["ocr_text_id"])
        det_obj = det_by_id.get(det_id)
        ocr_obj = ocr_by_id.get(ocr_id)
        if not det_obj or not ocr_obj:
            continue
        det_ref = det_ref_by_id.get(det_id, det_id)
        ocr_ref = ocr_ref_by_id.get(ocr_id, ocr_id)
        assoc_ref = f"ASSOC-{idx}"
        # Association cites its underlying detection + OCR bbox when referenced
        evidence_catalog[assoc_ref] = {
            "kind": "association",
            "id": str(assoc["id"]),
            "page_number": int(assoc["page_number"]),
            "label": f"{det_obj['label']} -> {ocr_obj['text']}",
            "confidence": float(assoc["confidence"]),
            "bbox": {
                "x1": float(det_obj["bbox_x1"]),
                "y1": float(det_obj["bbox_y1"]),
                "x2": float(det_obj["bbox_x2"]),
                "y2": float(det_obj["bbox_y2"]),
            },
            "linked_refs": [det_ref, ocr_ref],
        }
        association_lines.append(
            f"- [{assoc_ref}] page={assoc['page_number']} {det_ref} ({det_obj['label']}) "
            f"<-> {ocr_ref} (\"{ocr_obj['text']}\") "
            f"distance={float(assoc['distance']):.1f}px link_conf={float(assoc['confidence']):.2f}"
        )

    evidence_text = "\n".join(
        [
            f"Selected Drawing Page: {target_page_num} of {len(pages)}",
            "",
            "Component-to-Label Associations:",
            *(association_lines or ["- None"]),
            "",
            "YOLO Component Detections:",
            *(detection_lines or ["- None"]),
            "",
            "PaddleOCR Extracted Text:",
            *(ocr_lines or ["- None"]),
        ]
    )

    page_image_path = (
        target_page.get("raw_image_path")
        or target_page.get("preprocessed_image_path")
        or ""
    )

    logger.info(
        "RAG retrieved page %d for doc %s (%d dets, %d ocr, %d assocs)",
        target_page_num,
        document_id,
        len(ranked_detections),
        len(ranked_ocr_texts),
        len(association_lines),
    )

    return {
        "page_number": target_page_num,
        "total_pages": len(pages),
        "page_image_path": page_image_path,
        "evidence_text": evidence_text,
        "evidence_catalog": evidence_catalog,
    }
