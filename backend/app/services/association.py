"""Component-to-OCR label association service (Phase 4)."""

from typing import List


def associate_detections_with_ocr(detections: List[dict], ocr_texts: List[dict]) -> List[dict]:
    """Link each detected component to its nearest OCR label by bounding-box distance. Implemented in Phase 4."""
    raise NotImplementedError("Label association will be implemented in Phase 4.")

