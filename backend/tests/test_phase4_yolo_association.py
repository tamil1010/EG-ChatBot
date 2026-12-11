"""Phase 4 tests for pluggable YOLO detection and bounding-box label association."""

import sys
from pathlib import Path

import pytest

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.services import detector, pipeline  # noqa: E402
from app.services.association import (  # noqa: E402
    associate_detections_with_ocr,
    bbox_edge_distance,
)
from tests.test_phase1_upload import InMemorySupabaseService  # noqa: E402


def test_resolve_weights_source_custom_and_fallback(tmp_path):
    custom_weights = tmp_path / "best.pt"
    custom_weights.write_bytes(b"fake-weights")

    src, name, used_fallback = detector._resolve_weights_source(
        str(custom_weights),
        fallback_weights="yolov8n.pt",
    )
    assert src == str(custom_weights)
    assert name == "best.pt"
    assert used_fallback is False

    # Missing custom weights falls back cleanly when fallback is configured
    missing = tmp_path / "missing_best.pt"
    src2, name2, used_fallback2 = detector._resolve_weights_source(
        str(missing),
        fallback_weights="yolov8n.pt",
    )
    assert src2 == "yolov8n.pt"
    assert name2 == "yolov8n.pt"
    assert used_fallback2 is True

    # Bare model identifier stays direct
    src3, name3, used_fallback3 = detector._resolve_weights_source("yolo11n.pt")
    assert src3 == "yolo11n.pt"
    assert name3 == "yolo11n.pt"
    assert used_fallback3 is False

    with pytest.raises(FileNotFoundError):
        detector._resolve_weights_source(str(missing), fallback_weights=None)


def test_ultralytics_detector_parses_real_boxes(tmp_path, monkeypatch):
    class _FakeArray:
        def __init__(self, data):
            self._data = data

        def tolist(self):
            return self._data

    class _FakeBoxes:
        def __init__(self, xyxy, conf, cls):
            self.xyxy = _FakeArray(xyxy)
            self.conf = _FakeArray(conf)
            self.cls = _FakeArray(cls)

        def __len__(self):
            return len(self.xyxy._data)

    class _FakeResult:
        def __init__(self):
            self.names = {0: "pump", 1: "valve"}
            self.boxes = _FakeBoxes(
                xyxy=[[100.0, 150.0, 220.0, 270.0], [400.0, 120.0, 460.0, 180.0]],
                conf=[0.92, 0.85],
                cls=[0, 1],
            )

    class _FakeYoloModel:
        names = {0: "pump", 1: "valve"}

        def predict(self, source, conf, iou, verbose=False):
            return [_FakeResult()]

    weights_file = tmp_path / "best.pt"
    weights_file.write_bytes(b"pt")
    monkeypatch.setattr(detector, "_load_ultralytics_model", lambda src: _FakeYoloModel())

    det = detector.UltralyticsYoloDetector(weights_path=str(weights_file))
    items = det.detect(str(tmp_path / "page_1.png"), conf_threshold=0.25)

    assert det.model_name == "best.pt"
    assert len(items) == 2
    assert items[0]["label"] == "pump"
    assert items[0]["confidence"] == 0.92
    assert items[0]["bbox_x1"] == 100.0
    assert items[1]["label"] == "valve"


def test_bbox_edge_distance_and_association():
    box_a = {"bbox_x1": 100, "bbox_y1": 100, "bbox_x2": 200, "bbox_y2": 200}
    box_overlap = {"bbox_x1": 150, "bbox_y1": 150, "bbox_x2": 250, "bbox_y2": 250}
    box_right = {"bbox_x1": 230, "bbox_y1": 140, "bbox_x2": 290, "bbox_y2": 180}

    assert bbox_edge_distance(box_a, box_overlap) == 0.0
    assert bbox_edge_distance(box_a, box_right) == 30.0

    detections = [
        {
            "id": "det-pump",
            "document_id": "doc-1",
            "page_number": 1,
            "label": "pump",
            "confidence": 0.90,
            "bbox_x1": 100.0,
            "bbox_y1": 100.0,
            "bbox_x2": 200.0,
            "bbox_y2": 200.0,
        },
        {
            "id": "det-far",
            "document_id": "doc-1",
            "page_number": 1,
            "label": "valve",
            "confidence": 0.80,
            "bbox_x1": 1500.0,
            "bbox_y1": 1500.0,
            "bbox_x2": 1560.0,
            "bbox_y2": 1560.0,
        },
    ]
    ocr_texts = [
        {
            "id": "ocr-p101",
            "page_number": 1,
            "text": "P-101",
            "confidence": 0.95,
            "bbox_x1": 220.0,
            "bbox_y1": 130.0,
            "bbox_x2": 280.0,
            "bbox_y2": 160.0,
        },
        {
            "id": "ocr-other",
            "page_number": 1,
            "text": "TANK-1",
            "confidence": 0.95,
            "bbox_x1": 500.0,
            "bbox_y1": 500.0,
            "bbox_x2": 600.0,
            "bbox_y2": 540.0,
        },
    ]

    assocs = associate_detections_with_ocr(
        detections=detections,
        ocr_texts=ocr_texts,
        max_distance=200.0,
    )
    assert len(assocs) == 1
    assert assocs[0]["detection_id"] == "det-pump"
    assert assocs[0]["ocr_text_id"] == "ocr-p101"
    assert assocs[0]["distance"] == 20.0
    assert 0.0 < assocs[0]["confidence"] <= 1.0


def test_pipeline_runs_yolo_ocr_and_association_together(tmp_path, monkeypatch):
    fake_storage = InMemorySupabaseService()
    doc_id = "00000000-0000-0000-0000-000000000456"
    fake_storage.create_document(
        {
            "id": doc_id,
            "filename": "pid.png",
            "original_filename": "pid.png",
            "file_type": "png",
            "mime_type": "image/png",
            "file_size_bytes": 200,
            "storage_bucket": "engineering-drawings",
            "storage_path": f"{doc_id}/pid.png",
            "status": "uploading",
            "status_message": "Queued",
            "page_count": 0,
        }
    )

    raw_file = tmp_path / "page_1_raw.png"
    raw_file.write_bytes(b"raw")
    pre_file = tmp_path / "page_1_preprocessed.png"
    pre_file.write_bytes(b"pre")

    monkeypatch.setattr(
        pipeline,
        "render_document_pages",
        lambda file_bytes, file_type, output_dir, dpi=200: [
            {
                "page_number": 1,
                "raw_image_path": str(raw_file),
                "width": 1200,
                "height": 900,
            }
        ],
    )
    monkeypatch.setattr(
        pipeline,
        "preprocess_page_image",
        lambda input_path, output_path: {
            "output_path": str(pre_file),
            "width": 1200,
            "height": 900,
            "blur_score": 150.0,
            "is_low_quality": False,
        },
    )

    class _FakeDetector:
        model_name = "best.pt"

        def detect(self, image_path, conf_threshold=0.25, iou_threshold=0.45):
            return [
                {
                    "label": "pump",
                    "confidence": 0.93,
                    "bbox_x1": 100.0,
                    "bbox_y1": 100.0,
                    "bbox_x2": 220.0,
                    "bbox_y2": 220.0,
                    "model_name": "best.pt",
                }
            ]

    monkeypatch.setattr(
        pipeline,
        "get_detector",
        lambda weights_path, fallback_weights="yolov8n.pt": _FakeDetector(),
    )
    monkeypatch.setattr(
        pipeline,
        "extract_text_from_image",
        lambda image_path, fallback_image_path=None, lang="en", use_angle_cls=True: [
            {
                "text": "P-101",
                "confidence": 0.97,
                "bbox_x1": 230.0,
                "bbox_y1": 140.0,
                "bbox_x2": 300.0,
                "bbox_y2": 170.0,
                "polygon": [[230, 140], [300, 140], [300, 170], [230, 170]],
            }
        ],
    )

    pipeline.process_uploaded_document(
        document_id=doc_id,
        storage_service=fake_storage,
        file_bytes=b"img",
        file_type="png",
    )

    doc = fake_storage.get_document(doc_id)
    assert doc["status"] == "ready"
    extraction = fake_storage.get_extraction(doc_id)
    assert len(extraction["detections"]) == 1
    assert extraction["detections"][0]["label"] == "pump"
    assert len(extraction["ocr_texts"]) == 1
    assert len(extraction["associations"]) == 1
    assert extraction["associations"][0]["distance"] == 10.0
