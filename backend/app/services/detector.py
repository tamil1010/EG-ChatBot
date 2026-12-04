"""Pluggable YOLO component detection service (Phase 4)."""

from abc import ABC, abstractmethod
import logging
from pathlib import Path
import threading
from typing import Any, Dict, List, Optional, Tuple

logger = logging.getLogger(__name__)

_model_lock = threading.Lock()
_model_cache: Dict[str, Any] = {}


class BaseComponentDetector(ABC):
    """Abstract interface for pluggable engineering component detectors."""

    @property
    @abstractmethod
    def model_name(self) -> str:
        """Identifier of the active weights/model."""

    @abstractmethod
    def detect(
        self,
        image_path: str,
        conf_threshold: float = 0.25,
        iou_threshold: float = 0.45,
    ) -> List[Dict[str, Any]]:
        """Run object detection on an image and return real detections only."""


def _resolve_weights_source(
    weights_path: str,
    fallback_weights: Optional[str] = "yolov8n.pt",
) -> Tuple[str, str, bool]:
    """
    Determine which YOLO weights source to load.

    Returns (source_arg_for_YOLO, display_model_name, used_fallback).
    """
    candidate = Path(weights_path)
    if candidate.is_file():
        return str(candidate), candidate.name, False

    # Bare model identifier such as 'yolov8n.pt' (Ultralytics auto-downloads/caches it)
    if len(candidate.parts) == 1 and candidate.suffix in (".pt", ".onnx"):
        return weights_path, candidate.name, False

    if fallback_weights:
        logger.warning(
            "Custom YOLO weights not found at '%s'; falling back to pretrained '%s'.",
            weights_path,
            fallback_weights,
        )
        return fallback_weights, Path(fallback_weights).name, True

    raise FileNotFoundError(
        f"YOLO weights file not found at '{weights_path}' and no fallback weights configured."
    )


def _load_ultralytics_model(source: str) -> Any:
    """Lazily load and cache an Ultralytics YOLO model instance."""
    with _model_lock:
        if source in _model_cache:
            return _model_cache[source]

        try:
            from ultralytics import YOLO
        except ImportError as exc:
            raise RuntimeError(
                "Ultralytics is not installed. Run `pip install ultralytics` from requirements.txt."
            ) from exc

        model = YOLO(source)
        _model_cache[source] = model
        logger.info("Loaded Ultralytics YOLO weights from '%s'", source)
        return model


class UltralyticsYoloDetector(BaseComponentDetector):
    """Ultralytics YOLO detector supporting custom Colab `.pt`/`.onnx` or pretrained fallback."""

    def __init__(
        self,
        weights_path: str,
        fallback_weights: Optional[str] = "yolov8n.pt",
    ) -> None:
        source, display_name, used_fallback = _resolve_weights_source(
            weights_path=weights_path,
            fallback_weights=fallback_weights,
        )
        self._source = source
        self._display_name = (
            f"{display_name} (fallback)" if used_fallback else display_name
        )
        self._model = _load_ultralytics_model(source)

    @property
    def model_name(self) -> str:
        return self._display_name

    def detect(
        self,
        image_path: str,
        conf_threshold: float = 0.25,
        iou_threshold: float = 0.45,
    ) -> List[Dict[str, Any]]:
        """Run inference on an image and return real bounding boxes, classes, and confidences."""
        results = self._model.predict(
            source=str(image_path),
            conf=conf_threshold,
            iou=iou_threshold,
            verbose=False,
        )
        if not results:
            return []

        result = results[0]
        names = getattr(result, "names", None) or getattr(self._model, "names", {}) or {}
        boxes = getattr(result, "boxes", None)
        if boxes is None or len(boxes) == 0:
            logger.info("YOLO (%s) found 0 detections on %s", self.model_name, image_path)
            return []

        xyxy_list = boxes.xyxy.tolist()
        conf_list = boxes.conf.tolist()
        cls_list = boxes.cls.tolist()

        detections: List[Dict[str, Any]] = []
        for xyxy, conf, cls_id in zip(xyxy_list, conf_list, cls_list):
            if len(xyxy) < 4:
                continue
            cid = int(cls_id)
            label = (
                str(names.get(cid, f"class_{cid}"))
                if isinstance(names, dict)
                else str(names[cid])
                if cid < len(names)
                else f"class_{cid}"
            )
            detections.append(
                {
                    "label": label,
                    "confidence": float(conf),
                    "bbox_x1": float(xyxy[0]),
                    "bbox_y1": float(xyxy[1]),
                    "bbox_x2": float(xyxy[2]),
                    "bbox_y2": float(xyxy[3]),
                    "model_name": self.model_name,
                }
            )

        logger.info(
            "YOLO (%s) detected %d component(s) on %s",
            self.model_name,
            len(detections),
            image_path,
        )
        return detections


def get_detector(
    weights_path: str,
    fallback_weights: Optional[str] = "yolov8n.pt",
) -> BaseComponentDetector:
    """Factory returning the configured pluggable component detector."""
    return UltralyticsYoloDetector(
        weights_path=weights_path,
        fallback_weights=fallback_weights,
    )


def detect_components(
    image_path: str,
    weights_path: str,
    conf_threshold: float = 0.25,
    iou_threshold: float = 0.45,
    fallback_weights: Optional[str] = "yolov8n.pt",
) -> List[Dict[str, Any]]:
    """Detect engineering components using the configured pluggable YOLO detector."""
    detector = get_detector(
        weights_path=weights_path,
        fallback_weights=fallback_weights,
    )
    return detector.detect(
        image_path=image_path,
        conf_threshold=conf_threshold,
        iou_threshold=iou_threshold,
    )
