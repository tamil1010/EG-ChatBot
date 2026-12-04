"""Component-to-OCR label association service (Phase 4)."""

import logging
import math
from typing import Any, Dict, List, Optional, Tuple

logger = logging.getLogger(__name__)


def bbox_edge_distance(box_a: Dict[str, Any], box_b: Dict[str, Any]) -> float:
    """
    Compute minimum Euclidean distance between two axis-aligned bounding boxes.
    Returns 0.0 when boxes touch or overlap.
    """
    dx = max(
        0.0,
        float(box_a["bbox_x1"]) - float(box_b["bbox_x2"]),
        float(box_b["bbox_x1"]) - float(box_a["bbox_x2"]),
    )
    dy = max(
        0.0,
        float(box_a["bbox_y1"]) - float(box_b["bbox_y2"]),
        float(box_b["bbox_y1"]) - float(box_a["bbox_y2"]),
    )
    return math.hypot(dx, dy)


def bbox_center_distance(box_a: Dict[str, Any], box_b: Dict[str, Any]) -> float:
    """Compute Euclidean distance between centers of two bounding boxes."""
    ax = (float(box_a["bbox_x1"]) + float(box_a["bbox_x2"])) / 2.0
    ay = (float(box_a["bbox_y1"]) + float(box_a["bbox_y2"])) / 2.0
    bx = (float(box_b["bbox_x1"]) + float(box_b["bbox_x2"])) / 2.0
    by = (float(box_b["bbox_y1"]) + float(box_b["bbox_y2"])) / 2.0
    return math.hypot(ax - bx, ay - by)


def _bbox_diagonal(box: Dict[str, Any]) -> float:
    w = max(0.0, float(box["bbox_x2"]) - float(box["bbox_x1"]))
    h = max(0.0, float(box["bbox_y2"]) - float(box["bbox_y1"]))
    return math.hypot(w, h)


def associate_detections_with_ocr(
    detections: List[Dict[str, Any]],
    ocr_texts: List[Dict[str, Any]],
    page_dimensions: Optional[Dict[int, Tuple[int, int]]] = None,
    max_distance: Optional[float] = None,
) -> List[Dict[str, Any]]:
    """
    Link each detected component to its nearest OCR label on the same page
    using edge-to-edge bounding-box distance (with center distance tie-breaking).

    Expects persisted `detections` and `ocr_texts` dicts containing `id` and `page_number`.
    Returns association records ready for PostgreSQL insertion.
    """
    if not detections or not ocr_texts:
        return []

    ocr_by_page: Dict[int, List[Dict[str, Any]]] = {}
    for ocr in ocr_texts:
        page_num = int(ocr.get("page_number", 1))
        ocr_by_page.setdefault(page_num, []).append(ocr)

    associations: List[Dict[str, Any]] = []

    for det in detections:
        page_num = int(det.get("page_number", 1))
        candidates = ocr_by_page.get(page_num, [])
        if not candidates:
            continue

        if max_distance is not None:
            limit = max_distance
        elif page_dimensions and page_num in page_dimensions:
            w, h = page_dimensions[page_num]
            limit = 0.25 * math.hypot(w, h)
        else:
            limit = 600.0

        best_ocr: Optional[Dict[str, Any]] = None
        best_edge_dist = float("inf")
        best_center_dist = float("inf")

        for ocr in candidates:
            edge_dist = bbox_edge_distance(det, ocr)
            center_dist = bbox_center_distance(det, ocr)
            if (edge_dist, center_dist) < (best_edge_dist, best_center_dist):
                best_edge_dist = edge_dist
                best_center_dist = center_dist
                best_ocr = ocr

        if best_ocr is None or best_edge_dist > limit:
            continue

        scale = max(_bbox_diagonal(det), 80.0)
        proximity = 1.0 / (1.0 + (best_edge_dist / scale))
        det_conf = max(0.0, min(1.0, float(det.get("confidence", 0.0))))
        ocr_conf = max(0.0, min(1.0, float(best_ocr.get("confidence", 0.0))))
        combined_conf = round(proximity * math.sqrt(det_conf * ocr_conf), 4)

        record: Dict[str, Any] = {
            "page_number": page_num,
            "detection_id": det["id"],
            "ocr_text_id": best_ocr["id"],
            "distance": round(best_edge_dist, 2),
            "confidence": combined_conf,
        }
        if det.get("document_id") is not None:
            record["document_id"] = det["document_id"]
        associations.append(record)

    logger.info(
        "Associated %d detection(s) with nearest OCR labels (from %d detections, %d OCR items)",
        len(associations),
        len(detections),
        len(ocr_texts),
    )
    return associations
