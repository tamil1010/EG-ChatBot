"""Phase 2 & 3 tests for PDF/image rendering, OpenCV preprocessing, PaddleOCR parsing, and pipeline."""

import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.services import pipeline  # noqa: E402
from app.services.ocr import _parse_paddle_output  # noqa: E402
from tests.test_phase1_upload import InMemorySupabaseService  # noqa: E402


def test_parse_paddle_v2_and_empty_results():
    assert _parse_paddle_output(None) == []
    assert _parse_paddle_output([]) == []
    assert _parse_paddle_output([None]) == []

    v2_sample = [
        [
            [[[10, 20], [110, 20], [110, 50], [10, 50]], ("P-101", 0.98)],
            [[[200, 300], [260, 300], [260, 320], [200, 320]], ("   ", 0.50)],
        ]
    ]
    parsed = _parse_paddle_output(v2_sample)
    assert len(parsed) == 1
    assert parsed[0]["text"] == "P-101"
    assert parsed[0]["confidence"] == 0.98
    assert parsed[0]["bbox_x1"] == 10.0
    assert parsed[0]["bbox_y1"] == 20.0
    assert parsed[0]["bbox_x2"] == 110.0
    assert parsed[0]["bbox_y2"] == 50.0


def test_parse_paddle_v3_format():
    import numpy as np

    v3_sample = [
        {
            "rec_texts": ["V-12", "Ø150"],
            "rec_scores": np.array([0.94, 0.89]),
            "rec_polys": np.array([
                [[5, 5], [45, 5], [45, 25], [5, 25]],
                [[50, 60], [120, 60], [120, 80], [50, 80]],
            ]),
        }
    ]
    parsed = _parse_paddle_output(v3_sample)
    assert len(parsed) == 2
    assert parsed[0]["text"] == "V-12"
    assert parsed[1]["text"] == "Ø150"
    assert parsed[1]["bbox_x2"] == 120.0


def test_pipeline_end_to_end_with_mocked_engines(tmp_path, monkeypatch):
    fake_storage = InMemorySupabaseService()
    doc_id = "00000000-0000-0000-0000-000000000123"
    fake_storage.create_document(
        {
            "id": doc_id,
            "filename": "drawing.png",
            "original_filename": "drawing.png",
            "file_type": "png",
            "mime_type": "image/png",
            "file_size_bytes": 100,
            "storage_bucket": "engineering-drawings",
            "storage_path": f"{doc_id}/drawing.png",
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
                "width": 1000,
                "height": 800,
            }
        ],
    )
    monkeypatch.setattr(
        pipeline,
        "preprocess_page_image",
        lambda input_path, output_path: {
            "output_path": str(pre_file),
            "width": 1000,
            "height": 800,
            "blur_score": 120.0,
            "is_low_quality": False,
        },
    )
    class _NoopDetector:
        model_name = "noop.pt"

        def detect(self, image_path, conf_threshold=0.25, iou_threshold=0.45):
            return []

    monkeypatch.setattr(
        pipeline,
        "get_detector",
        lambda weights_path, fallback_weights="yolov8n.pt": _NoopDetector(),
    )
    monkeypatch.setattr(
        pipeline,
        "extract_text_from_image",
        lambda image_path, fallback_image_path=None, lang="en", use_angle_cls=True: [
            {
                "text": "P-101",
                "confidence": 0.96,
                "bbox_x1": 100.0,
                "bbox_y1": 200.0,
                "bbox_x2": 180.0,
                "bbox_y2": 230.0,
                "polygon": [[100, 200], [180, 200], [180, 230], [100, 230]],
            }
        ],
    )

    pipeline.process_uploaded_document(
        document_id=doc_id,
        storage_service=fake_storage,
        file_bytes=b"fake-bytes",
        file_type="png",
    )

    doc = fake_storage.get_document(doc_id)
    assert doc["status"] == "ready"
    assert doc["page_count"] == 1
    assert fake_storage.get_page(doc_id, 1)["width"] == 1000
    extraction = fake_storage.get_extraction(doc_id)
    assert len(extraction["ocr_texts"]) == 1
    assert extraction["ocr_texts"][0]["text"] == "P-101"
