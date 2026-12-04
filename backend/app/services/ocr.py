"""PaddleOCR text extraction service (Phase 3)."""

import inspect
import logging
import os
import threading
from typing import Any, Dict, List, Optional, Tuple

logger = logging.getLogger(__name__)

_ocr_lock = threading.Lock()
_ocr_instances: Dict[Tuple[str, bool], Any] = {}


def _get_ocr_engine(lang: str = "en", use_angle_cls: bool = True) -> Any:
    """Lazily initialize and cache a PaddleOCR instance (supports both 2.x and 3.x)."""
    key = (lang, use_angle_cls)
    with _ocr_lock:
        if key in _ocr_instances:
            return _ocr_instances[key]

        try:
            # Disable oneDNN/MKLDNN by default on Windows CPU to prevent Paddle 3.x PIR crashes
            os.environ.setdefault("FLAGS_use_mkldnn", "0")
            from paddleocr import PaddleOCR
        except ImportError as exc:
            raise RuntimeError(
                "PaddleOCR is not installed. Install paddleocr and paddlepaddle from requirements.txt."
            ) from exc

        sig = inspect.signature(PaddleOCR.__init__)
        params = sig.parameters

        if "use_textline_orientation" in params:
            # PaddleOCR 3.x (PaddleX-backed); keep higher det limit for wide CAD drawings
            engine = PaddleOCR(
                lang=lang,
                use_doc_orientation_classify=False,
                use_doc_unwarping=False,
                use_textline_orientation=use_angle_cls,
                text_det_limit_side_len=1920,
                text_det_limit_type="max",
                enable_mkldnn=False,
            )
        else:
            # PaddleOCR 2.x
            kwargs: Dict[str, Any] = {
                "use_angle_cls": use_angle_cls,
                "lang": lang,
            }
            if "show_log" in params:
                kwargs["show_log"] = False
            engine = PaddleOCR(**kwargs)

        _ocr_instances[key] = engine
        logger.info("Initialized PaddleOCR engine (lang=%s, angle_cls=%s)", lang, use_angle_cls)
        return engine


def _polygon_to_bbox(polygon: List[List[float]]) -> Dict[str, float]:
    """Convert a 4-point polygon [[x, y], ...] into an axis-aligned bounding box."""
    xs = [float(pt[0]) for pt in polygon]
    ys = [float(pt[1]) for pt in polygon]
    return {
        "bbox_x1": min(xs),
        "bbox_y1": min(ys),
        "bbox_x2": max(xs),
        "bbox_y2": max(ys),
    }


def _safe_seq(value: Any) -> list:
    """Convert None, lists, or numpy arrays into a plain Python list safely."""
    if value is None:
        return []
    if hasattr(value, "tolist"):
        return value.tolist()
    return list(value)


def _extract_from_mapping(mapping: Any, parsed: List[Dict[str, Any]]) -> None:
    """Extract normalized OCR items from a PaddleOCR 3.x dict / OCRResult mapping."""
    res_val = mapping.get("res") if hasattr(mapping, "get") else None
    payload = res_val if isinstance(res_val, dict) else mapping

    rec_texts = _safe_seq(payload.get("rec_texts"))
    rec_scores = _safe_seq(payload.get("rec_scores"))
    polys = _safe_seq(payload.get("rec_polys"))
    if len(polys) == 0:
        polys = _safe_seq(payload.get("dt_polys"))
    rec_boxes = _safe_seq(payload.get("rec_boxes"))

    for idx, text in enumerate(rec_texts):
        cleaned = str(text).strip()
        if not cleaned:
            continue
        conf = float(rec_scores[idx]) if idx < len(rec_scores) else 0.0

        polygon: List[List[float]] = []
        if idx < len(polys) and polys[idx] is not None:
            poly_raw = _safe_seq(polys[idx])
            polygon = [[float(p[0]), float(p[1])] for p in poly_raw]

        if len(polygon) >= 2:
            bbox = _polygon_to_bbox(polygon)
        elif idx < len(rec_boxes) and rec_boxes[idx] is not None:
            box_raw = _safe_seq(rec_boxes[idx])
            if len(box_raw) < 4:
                continue
            x1, y1, x2, y2 = (
                float(box_raw[0]),
                float(box_raw[1]),
                float(box_raw[2]),
                float(box_raw[3]),
            )
            bbox = {"bbox_x1": x1, "bbox_y1": y1, "bbox_x2": x2, "bbox_y2": y2}
            polygon = [[x1, y1], [x2, y1], [x2, y2], [x1, y2]]
        else:
            continue

        parsed.append(
            {
                "text": cleaned,
                "confidence": conf,
                **bbox,
                "polygon": polygon,
            }
        )


def _parse_paddle_output(raw_result: Any) -> List[Dict[str, Any]]:
    """
    Normalize outputs from PaddleOCR 2.x (`ocr.ocr(...)`) and 3.x (`predict(...)` / `OCRResult`)
    into a uniform list of dicts: {text, confidence, bbox_x1, bbox_y1, bbox_x2, bbox_y2, polygon}.
    """
    if not raw_result:
        return []

    parsed: List[Dict[str, Any]] = []

    for item in raw_result:
        if item is None:
            continue

        # PaddleOCR 3.x dict-like / OCRResult format
        if isinstance(item, dict) or (
            hasattr(item, "get") and not isinstance(item, list)
        ):
            _extract_from_mapping(item, parsed)
            continue

        # PaddleOCR 2.x format: list of [polygon, (text, confidence)]
        if isinstance(item, list):
            for line in item:
                if not line or len(line) < 2:
                    continue
                poly_raw, text_info = line[0], line[1]
                if not isinstance(text_info, (list, tuple)) or len(text_info) < 2:
                    continue
                cleaned = str(text_info[0]).strip()
                if not cleaned:
                    continue
                conf = float(text_info[1])
                polygon = [[float(p[0]), float(p[1])] for p in poly_raw]
                if len(polygon) < 2:
                    continue
                bbox = _polygon_to_bbox(polygon)
                parsed.append(
                    {
                        "text": cleaned,
                        "confidence": conf,
                        **bbox,
                        "polygon": polygon,
                    }
                )

    return parsed


def _run_engine(engine: Any, image_path: str, use_angle_cls: bool) -> List[Dict[str, Any]]:
    """Invoke PaddleOCR safely across 2.x (`ocr`) and 3.x (`predict`) APIs."""
    if hasattr(engine, "predict"):
        raw = list(engine.predict(str(image_path)))
        return _parse_paddle_output(raw)

    if hasattr(engine, "ocr"):
        try:
            raw = engine.ocr(str(image_path), cls=use_angle_cls)
        except TypeError:
            raw = engine.ocr(str(image_path))
        return _parse_paddle_output(raw)

    raise RuntimeError("Unsupported PaddleOCR engine interface.")


def extract_text_from_image(
    image_path: str,
    fallback_image_path: Optional[str] = None,
    lang: str = "en",
    use_angle_cls: bool = True,
) -> List[Dict[str, Any]]:
    """
    Extract text, bounding boxes, and confidence scores using PaddleOCR.

    Handles empty OCR results gracefully by returning an empty list. If the
    preprocessed image returns no text and `fallback_image_path` is provided,
    attempts extraction once on the fallback image.
    """
    engine = _get_ocr_engine(lang=lang, use_angle_cls=use_angle_cls)

    try:
        results = _run_engine(engine, image_path, use_angle_cls=use_angle_cls)
    except Exception as exc:
        logger.exception("PaddleOCR failed on %s: %s", image_path, exc)
        results = []

    if not results and fallback_image_path:
        logger.info(
            "No OCR text found on preprocessed image %s; trying fallback %s",
            image_path,
            fallback_image_path,
        )
        try:
            results = _run_engine(engine, fallback_image_path, use_angle_cls=use_angle_cls)
        except Exception as exc:
            logger.exception("PaddleOCR fallback failed on %s: %s", fallback_image_path, exc)
            results = []

    logger.info("PaddleOCR extracted %d text items from %s", len(results), image_path)
    return results
