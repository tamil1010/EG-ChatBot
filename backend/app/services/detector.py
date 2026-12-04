"""Pluggable YOLO component detection service (Phase 4)."""

from typing import List


def detect_components(image_path: str, weights_path: str, conf_threshold: float = 0.25) -> List[dict]:
    """Detect engineering components using Ultralytics YOLO. Implemented in Phase 4."""
    raise NotImplementedError("YOLO object detection will be implemented in Phase 4.")

