"""Phase 1 tests for upload validation, storage integration, and document endpoints."""

from datetime import datetime, timezone
from typing import Any, Dict, List, Optional
import sys
from pathlib import Path

from fastapi.testclient import TestClient

# Ensure backend/ is importable when pytest runs from repo root or backend/
BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.main import create_app  # noqa: E402
from app.services.storage import get_supabase_service  # noqa: E402


class InMemorySupabaseService:
    """Test double simulating Supabase Storage and PostgreSQL tables."""

    def __init__(self) -> None:
        self.bucket_checked = False
        self.files: Dict[str, bytes] = {}
        self.documents: Dict[str, Dict[str, Any]] = {}

    def ensure_bucket_exists(self) -> None:
        self.bucket_checked = True

    def upload_original_file(
        self,
        storage_path: str,
        file_bytes: bytes,
        content_type: str,
    ) -> str:
        self.files[storage_path] = file_bytes
        return storage_path

    def delete_original_file(self, storage_path: str) -> None:
        self.files.pop(storage_path, None)

    def download_original_file(self, storage_path: str) -> bytes:
        return self.files[storage_path]

    def create_signed_url(
        self,
        storage_path: str,
        expires_in: int = 3600,
    ) -> Optional[str]:
        if storage_path in self.files:
            return f"https://example.supabase.co/storage/v1/object/sign/{storage_path}"
        return None

    def create_document(self, record: Dict[str, Any]) -> Dict[str, Any]:
        now = datetime.now(timezone.utc).isoformat()
        row = {
            **record,
            "error_message": None,
            "created_at": now,
            "updated_at": now,
        }
        self.documents[record["id"]] = row
        return row

    def update_document(
        self,
        document_id: str,
        updates: Dict[str, Any],
    ) -> Dict[str, Any]:
        row = self.documents[document_id]
        row.update(updates)
        row["updated_at"] = datetime.now(timezone.utc).isoformat()
        return row

    def get_document(self, document_id: str) -> Optional[Dict[str, Any]]:
        return self.documents.get(document_id)

    def list_documents(self, limit: int = 100) -> List[Dict[str, Any]]:
        return list(self.documents.values())[:limit]

    def get_page(self, document_id: str, page_number: int) -> Optional[Dict[str, Any]]:
        return next(
            (
                p
                for p in getattr(self, "pages", {}).get(document_id, [])
                if p["page_number"] == page_number
            ),
            None,
        )

    def list_pages(self, document_id: str) -> List[Dict[str, Any]]:
        return sorted(
            getattr(self, "pages", {}).get(document_id, []),
            key=lambda p: p["page_number"],
        )

    def upsert_pages(
        self,
        document_id: str,
        pages: List[Dict[str, Any]],
    ) -> List[Dict[str, Any]]:
        if not hasattr(self, "pages"):
            self.pages: Dict[str, List[Dict[str, Any]]] = {}
        saved = []
        for idx, p in enumerate(pages, start=1):
            saved.append({"id": f"page-{idx}", **p})
        self.pages[document_id] = saved
        return saved

    def replace_ocr_texts(
        self,
        document_id: str,
        records: List[Dict[str, Any]],
    ) -> List[Dict[str, Any]]:
        if not hasattr(self, "ocr_texts"):
            self.ocr_texts: Dict[str, List[Dict[str, Any]]] = {}
        saved = [{"id": f"ocr-{idx}", **r} for idx, r in enumerate(records, start=1)]
        self.ocr_texts[document_id] = saved
        return saved

    def replace_detections(
        self,
        document_id: str,
        records: List[Dict[str, Any]],
    ) -> List[Dict[str, Any]]:
        if not hasattr(self, "detections"):
            self.detections: Dict[str, List[Dict[str, Any]]] = {}
        saved = [{"id": f"det-{idx}", **r} for idx, r in enumerate(records, start=1)]
        self.detections[document_id] = saved
        return saved

    def replace_associations(
        self,
        document_id: str,
        records: List[Dict[str, Any]],
    ) -> List[Dict[str, Any]]:
        if not hasattr(self, "associations"):
            self.associations: Dict[str, List[Dict[str, Any]]] = {}
        saved = [{"id": f"assoc-{idx}", **r} for idx, r in enumerate(records, start=1)]
        self.associations[document_id] = saved
        return saved

    def get_extraction(self, document_id: str) -> Dict[str, List[Dict[str, Any]]]:
        return {
            "detections": getattr(self, "detections", {}).get(document_id, []),
            "ocr_texts": getattr(self, "ocr_texts", {}).get(document_id, []),
            "associations": getattr(self, "associations", {}).get(document_id, []),
        }

    def get_messages(self, document_id: str) -> List[Dict[str, Any]]:
        return list(getattr(self, "messages", {}).get(document_id, []))

    def create_chat_message(self, record: Dict[str, Any]) -> Dict[str, Any]:
        if not hasattr(self, "messages"):
            self.messages: Dict[str, List[Dict[str, Any]]] = {}
        row = {
            **record,
            "created_at": datetime.now(timezone.utc).isoformat(),
        }
        self.messages.setdefault(record["document_id"], []).append(row)
        return row


def _build_test_client():
    app = create_app()
    fake_service = InMemorySupabaseService()
    app.dependency_overrides[get_supabase_service] = lambda: fake_service
    return TestClient(app), fake_service


def test_health_endpoint():
    client, _ = _build_test_client()
    res = client.get("/api/health")
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "ok"
    assert body["phase"] == 6


def test_upload_valid_png_and_check_status_and_list():
    client, fake_service = _build_test_client()
    png_bytes = b"\x89PNG\r\n\x1a\n" + b"\x00" * 64

    res = client.post(
        "/api/documents",
        files={"file": ("pump_layout.png", png_bytes, "image/png")},
    )
    assert res.status_code == 201
    data = res.json()
    doc_id = data["id"]
    assert data["file_type"] == "png"
    assert data["original_file_url"] is not None
    assert data["storage_path"] in fake_service.files

    # Background task runs pipeline (without PyMuPDF/OCR deps it marks failed or ready)
    status_res = client.get(f"/api/documents/{doc_id}/status")
    assert status_res.status_code == 200
    assert status_res.json()["status"] in ("uploaded", "ready", "failed")

    list_res = client.get("/api/documents")
    assert list_res.status_code == 200
    assert list_res.json()["total"] == 1


def test_reject_unsupported_extension():
    client, _ = _build_test_client()
    res = client.post(
        "/api/documents",
        files={"file": ("notes.txt", b"hello", "text/plain")},
    )
    assert res.status_code == 400
    assert "Unsupported file type" in res.json()["detail"]


def test_reject_spoofed_pdf_magic_bytes():
    client, _ = _build_test_client()
    res = client.post(
        "/api/documents",
        files={"file": ("fake.pdf", b"not-actually-a-pdf", "application/pdf")},
    )
    assert res.status_code == 400
    assert "does not match a valid PDF" in res.json()["detail"]


def test_reject_empty_file():
    client, _ = _build_test_client()
    res = client.post(
        "/api/documents",
        files={"file": ("empty.png", b"", "image/png")},
    )
    assert res.status_code == 400
    assert "empty" in res.json()["detail"].lower()

