"""Phase 5 tests for RAG evidence retrieval, VLM answering, and chat persistence."""

import sys
from pathlib import Path
from uuid import UUID

import pytest

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.config import Settings  # noqa: E402
from app.routers import chat as chat_router  # noqa: E402
from app.schemas import ChatRequest  # noqa: E402
from app.services import rag, vlm  # noqa: E402
from tests.test_phase1_upload import InMemorySupabaseService  # noqa: E402


def _seed_ready_document(tmp_path: Path):
    storage = InMemorySupabaseService()
    doc_id = "00000000-0000-0000-0000-000000000789"
    storage.create_document(
        {
            "id": doc_id,
            "filename": "pid_plant.pdf",
            "original_filename": "pid_plant.pdf",
            "file_type": "pdf",
            "mime_type": "application/pdf",
            "file_size_bytes": 4096,
            "storage_bucket": "engineering-drawings",
            "storage_path": f"{doc_id}/pid_plant.pdf",
            "status": "ready",
            "status_message": "Ready",
            "page_count": 2,
        }
    )

    p1 = tmp_path / "page_1_raw.png"
    p1.write_bytes(b"\x89PNG\r\n\x1a\n" + b"\x00" * 16)
    p2 = tmp_path / "page_2_raw.png"
    p2.write_bytes(b"\x89PNG\r\n\x1a\n" + b"\x00" * 16)

    storage.upsert_pages(
        doc_id,
        [
            {
                "document_id": doc_id,
                "page_number": 1,
                "raw_image_path": str(p1),
                "preprocessed_image_path": str(p1),
                "width": 1000,
                "height": 800,
            },
            {
                "document_id": doc_id,
                "page_number": 2,
                "raw_image_path": str(p2),
                "preprocessed_image_path": str(p2),
                "width": 1000,
                "height": 800,
            },
        ],
    )
    dets = storage.replace_detections(
        doc_id,
        [
            {
                "document_id": doc_id,
                "page_number": 1,
                "label": "valve",
                "confidence": 0.88,
                "bbox_x1": 50.0,
                "bbox_y1": 50.0,
                "bbox_x2": 100.0,
                "bbox_y2": 100.0,
                "model_name": "best.pt",
            },
            {
                "document_id": doc_id,
                "page_number": 2,
                "label": "pump",
                "confidence": 0.94,
                "bbox_x1": 200.0,
                "bbox_y1": 300.0,
                "bbox_x2": 340.0,
                "bbox_y2": 420.0,
                "model_name": "best.pt",
            },
        ],
    )
    ocrs = storage.replace_ocr_texts(
        doc_id,
        [
            {
                "document_id": doc_id,
                "page_number": 2,
                "text": "P-101",
                "confidence": 0.97,
                "bbox_x1": 350.0,
                "bbox_y1": 340.0,
                "bbox_x2": 430.0,
                "bbox_y2": 370.0,
            }
        ],
    )
    storage.replace_associations(
        doc_id,
        [
            {
                "document_id": doc_id,
                "page_number": 2,
                "detection_id": dets[1]["id"],
                "ocr_text_id": ocrs[0]["id"],
                "distance": 10.0,
                "confidence": 0.91,
            }
        ],
    )
    return storage, doc_id


def test_rag_selects_relevant_page_and_builds_catalog(tmp_path):
    storage, doc_id = _seed_ready_document(tmp_path)
    ctx = rag.retrieve_drawing_context(
        document_id=doc_id,
        question="What is the ID of the pump?",
        storage_service=storage,
    )
    assert ctx["page_number"] == 2
    assert "P-101" in ctx["evidence_text"]
    assert "DET-1" in ctx["evidence_catalog"]
    assert "OCR-1" in ctx["evidence_catalog"]
    assert "ASSOC-1" in ctx["evidence_catalog"]


def test_vlm_requires_api_key_and_resolves_evidence(tmp_path, monkeypatch):
    storage, doc_id = _seed_ready_document(tmp_path)
    ctx = rag.retrieve_drawing_context(
        document_id=doc_id,
        question="What is the ID of the pump?",
        storage_service=storage,
    )

    unconfigured = Settings(VLM_PROVIDER="openai", VLM_API_KEY="your-vlm-api-key")
    with pytest.raises(vlm.VlmNotConfiguredError):
        vlm.answer_with_vlm(
            question="What is the ID of the pump?",
            page_image_path=ctx["page_image_path"],
            evidence_context=ctx,
            settings=unconfigured,
        )

    configured = Settings(VLM_PROVIDER="openai", VLM_API_KEY="sk-test-123", VLM_MODEL="gpt-4o-mini")
    monkeypatch.setattr(
        vlm,
        "_call_openai_compatible",
        lambda settings, user_prompt, image_b64: (
            '```json\n'
            '{"answer": "The pump ID is P-101 (ASSOC-1).", '
            '"is_uncertain": false, '
            '"cited_evidence_ids": ["ASSOC-1"]}\n'
            '```'
        ),
    )

    result = vlm.answer_with_vlm(
        question="What is the ID of the pump?",
        page_image_path=ctx["page_image_path"],
        evidence_context=ctx,
        settings=configured,
    )
    assert result["answer"] == "The pump ID is P-101 (ASSOC-1)."
    assert result["is_uncertain"] is False
    assert len(result["evidence"]) >= 1
    assert len(result["highlight_boxes"]) == 2  # linked DET + OCR bounding boxes


def test_vlm_marks_uncertain_when_missing(tmp_path, monkeypatch):
    storage, doc_id = _seed_ready_document(tmp_path)
    ctx = rag.retrieve_drawing_context(
        document_id=doc_id,
        question="What is the serial number of the boiler?",
        storage_service=storage,
    )
    configured = Settings(VLM_PROVIDER="gemini", VLM_API_KEY="gem-key-123", VLM_MODEL="gemini-2.5-flash")
    monkeypatch.setattr(
        vlm,
        "_call_gemini",
        lambda settings, user_prompt, image_b64: (
            '{"answer": "I am not sure; no boiler or serial number is visible in the drawing.", '
            '"is_uncertain": true, "cited_evidence_ids": []}'
        ),
    )

    result = vlm.answer_with_vlm(
        question="What is the serial number of the boiler?",
        page_image_path=ctx["page_image_path"],
        evidence_context=ctx,
        settings=configured,
    )
    assert result["is_uncertain"] is True
    assert result["highlight_boxes"] == []


def test_chat_endpoint_persists_user_and_assistant_messages(tmp_path, monkeypatch):
    storage, doc_id = _seed_ready_document(tmp_path)
    configured = Settings(VLM_PROVIDER="openai", VLM_API_KEY="sk-test-123", VLM_MODEL="gpt-4o-mini")
    monkeypatch.setattr(
        vlm,
        "_call_openai_compatible",
        lambda settings, user_prompt, image_b64: (
            '{"answer": "The pump is labeled P-101.", '
            '"is_uncertain": false, "cited_evidence_ids": ["DET-1", "OCR-1"]}'
        ),
    )

    async def _direct_threadpool(fn, *args, **kwargs):
        return fn(*args, **kwargs)

    monkeypatch.setattr(chat_router, "run_in_threadpool", _direct_threadpool)

    payload = ChatRequest(document_id=UUID(doc_id), question="What is the ID of the pump?")
    coro = chat_router.ask_drawing_question(
        payload=payload,
        settings=configured,
        storage=storage,
    )
    try:
        coro.send(None)
        raise AssertionError("Expected coroutine to complete")
    except StopIteration as stop:
        resp = stop.value

    assert resp.answer == "The pump is labeled P-101."
    assert len(resp.highlight_boxes) == 2

    saved_messages = storage.get_messages(doc_id)
    assert len(saved_messages) == 2
    assert saved_messages[0]["role"] == "user"
    assert saved_messages[1]["role"] == "assistant"
    assert len(saved_messages[1]["evidence"]) == 2
