"""Supabase Storage (original files only) and PostgreSQL database service."""

import logging
from typing import Any, Dict, List, Optional

import httpx
from supabase import Client, create_client

from app.config import Settings, get_settings

logger = logging.getLogger(__name__)


def _format_exception_detail(exc: Exception) -> str:
    """
    Extract the underlying HTTP response message when storage3's error parser
    fails (e.g. `AttributeError: 'dict' object has no attribute 'text'`).
    """
    seen = set()
    curr: Optional[BaseException] = exc
    while curr is not None and id(curr) not in seen:
        seen.add(id(curr))
        if isinstance(curr, httpx.HTTPStatusError):
            body = curr.response.text.strip()
            return f"HTTP {curr.response.status_code}: {body}"
        curr = curr.__cause__ or curr.__context__
    return str(exc)


class SupabaseNotConfiguredError(RuntimeError):
    """Raised when Supabase URL or key is missing or still uses placeholder values."""


class StorageServiceError(RuntimeError):
    """Raised when a Supabase Storage or PostgreSQL operation fails."""


class SupabaseService:
    """Encapsulates Supabase Storage (original drawings) and PostgreSQL operations."""

    def __init__(self, settings: Optional[Settings] = None) -> None:
        self.settings = settings or get_settings()
        self._client: Optional[Client] = None

    def _get_client(self) -> Client:
        if not self.settings.is_supabase_configured:
            raise SupabaseNotConfiguredError(
                "Supabase is not configured. Set SUPABASE_URL and SUPABASE_KEY in .env."
            )
        if self._client is None:
            self._client = create_client(
                self.settings.supabase_url,
                self.settings.supabase_key,
            )
        return self._client

    def ensure_bucket_exists(self) -> None:
        """Ensure the configured storage bucket exists (best-effort check)."""
        client = self._get_client()
        try:
            buckets = client.storage.list_buckets()
            bucket_names = {
                getattr(b, "name", None) or (b.get("name") if isinstance(b, dict) else None)
                for b in buckets
            }
            if self.settings.supabase_storage_bucket not in bucket_names:
                client.storage.create_bucket(
                    self.settings.supabase_storage_bucket,
                    options={"public": False},
                )
                logger.info(
                    "Created Supabase Storage bucket '%s'",
                    self.settings.supabase_storage_bucket,
                )
        except Exception as exc:
            # Non-fatal if key lacks bucket-admin permissions (SQL migration creates bucket too)
            logger.warning(
                "Bucket check skipped or failed: %s",
                _format_exception_detail(exc),
            )

    def upload_original_file(
        self,
        storage_path: str,
        file_bytes: bytes,
        content_type: str,
    ) -> str:
        """Upload the original PDF/image file bytes to Supabase Storage."""
        client = self._get_client()
        bucket = self.settings.supabase_storage_bucket
        try:
            client.storage.from_(bucket).upload(
                path=storage_path,
                file=file_bytes,
                file_options={"content-type": content_type, "upsert": "false"},
            )
            logger.info("Uploaded original file to %s/%s", bucket, storage_path)
            return storage_path
        except Exception as exc:
            detail = _format_exception_detail(exc)
            logger.exception("Failed to upload file to Supabase Storage: %s", detail)
            raise StorageServiceError(
                f"Failed to upload file to Supabase Storage: {detail}"
            ) from exc

    def delete_original_file(self, storage_path: str) -> None:
        """Remove an original file from Supabase Storage (used for rollback)."""
        client = self._get_client()
        bucket = self.settings.supabase_storage_bucket
        try:
            client.storage.from_(bucket).remove([storage_path])
        except Exception as exc:
            logger.warning("Rollback delete failed for %s: %s", storage_path, exc)

    def download_original_file(self, storage_path: str) -> bytes:
        """Download original drawing bytes from Supabase Storage."""
        client = self._get_client()
        bucket = self.settings.supabase_storage_bucket
        try:
            return client.storage.from_(bucket).download(storage_path)
        except Exception as exc:
            detail = _format_exception_detail(exc)
            logger.exception("Failed to download %s/%s: %s", bucket, storage_path, detail)
            raise StorageServiceError(
                f"Failed to download original file from Supabase Storage: {detail}"
            ) from exc

    def create_signed_url(
        self,
        storage_path: str,
        expires_in: int = 3600,
    ) -> Optional[str]:
        """Generate a temporary signed URL for downloading the original file."""
        client = self._get_client()
        bucket = self.settings.supabase_storage_bucket
        try:
            res = client.storage.from_(bucket).create_signed_url(
                storage_path,
                expires_in,
            )
            if isinstance(res, dict):
                return res.get("signedURL") or res.get("signedUrl")
            return getattr(res, "signed_url", None) or getattr(res, "signedURL", None)
        except Exception as exc:
            logger.warning("Could not create signed URL for %s: %s", storage_path, exc)
            return None

    def create_document(self, record: Dict[str, Any]) -> Dict[str, Any]:
        """Insert a new document row into public.documents."""
        client = self._get_client()
        try:
            response = client.table("documents").insert(record).execute()
            if not response.data:
                raise StorageServiceError("Insert into documents returned no data.")
            return response.data[0]
        except StorageServiceError:
            raise
        except Exception as exc:
            logger.exception("Database error inserting document: %s", exc)
            raise StorageServiceError(f"Database error creating document: {exc}") from exc

    def update_document(
        self,
        document_id: str,
        updates: Dict[str, Any],
    ) -> Dict[str, Any]:
        """Update fields on an existing document row."""
        client = self._get_client()
        try:
            response = (
                client.table("documents")
                .update(updates)
                .eq("id", document_id)
                .execute()
            )
            if not response.data:
                raise StorageServiceError(f"Document {document_id} not found for update.")
            return response.data[0]
        except StorageServiceError:
            raise
        except Exception as exc:
            logger.exception("Database error updating document %s: %s", document_id, exc)
            raise StorageServiceError(f"Database error updating document: {exc}") from exc

    def get_document(self, document_id: str) -> Optional[Dict[str, Any]]:
        """Fetch a single document by ID."""
        client = self._get_client()
        try:
            response = (
                client.table("documents")
                .select("*")
                .eq("id", document_id)
                .limit(1)
                .execute()
            )
            return response.data[0] if response.data else None
        except Exception as exc:
            logger.exception("Database error fetching document %s: %s", document_id, exc)
            raise StorageServiceError(f"Database error fetching document: {exc}") from exc

    def list_documents(self, limit: int = 100) -> List[Dict[str, Any]]:
        """List documents ordered by newest first."""
        client = self._get_client()
        try:
            response = (
                client.table("documents")
                .select("*")
                .order("created_at", desc=True)
                .limit(limit)
                .execute()
            )
            return response.data or []
        except Exception as exc:
            logger.exception("Database error listing documents: %s", exc)
            raise StorageServiceError(f"Database error listing documents: {exc}") from exc

    def get_page(self, document_id: str, page_number: int) -> Optional[Dict[str, Any]]:
        """Fetch a single page record for a document."""
        client = self._get_client()
        try:
            response = (
                client.table("pages")
                .select("*")
                .eq("document_id", document_id)
                .eq("page_number", page_number)
                .limit(1)
                .execute()
            )
            return response.data[0] if response.data else None
        except Exception as exc:
            logger.exception("Database error fetching page %s/%s: %s", document_id, page_number, exc)
            raise StorageServiceError(f"Database error fetching page: {exc}") from exc

    def list_pages(self, document_id: str) -> List[Dict[str, Any]]:
        """Fetch all page records for a document ordered by page number."""
        client = self._get_client()
        try:
            response = (
                client.table("pages")
                .select("*")
                .eq("document_id", document_id)
                .order("page_number", desc=False)
                .execute()
            )
            return response.data or []
        except Exception as exc:
            logger.exception("Database error listing pages for %s: %s", document_id, exc)
            raise StorageServiceError(f"Database error listing pages: {exc}") from exc

    def upsert_pages(
        self,
        document_id: str,
        pages: List[Dict[str, Any]],
    ) -> List[Dict[str, Any]]:
        """Replace stored page metadata for a document and return inserted rows."""
        client = self._get_client()
        try:
            client.table("pages").delete().eq("document_id", document_id).execute()
            if not pages:
                return []
            response = client.table("pages").insert(pages).execute()
            return response.data or []
        except Exception as exc:
            logger.exception("Database error saving pages for %s: %s", document_id, exc)
            raise StorageServiceError(f"Database error saving pages: {exc}") from exc

    def replace_ocr_texts(
        self,
        document_id: str,
        records: List[Dict[str, Any]],
    ) -> List[Dict[str, Any]]:
        """Replace stored OCR text records for a document."""
        client = self._get_client()
        try:
            client.table("ocr_texts").delete().eq("document_id", document_id).execute()
            if not records:
                return []
            response = client.table("ocr_texts").insert(records).execute()
            return response.data or []
        except Exception as exc:
            logger.exception("Database error saving OCR texts for %s: %s", document_id, exc)
            raise StorageServiceError(f"Database error saving OCR texts: {exc}") from exc

    def replace_detections(
        self,
        document_id: str,
        records: List[Dict[str, Any]],
    ) -> List[Dict[str, Any]]:
        """Replace stored YOLO detection records for a document."""
        client = self._get_client()
        try:
            client.table("detections").delete().eq("document_id", document_id).execute()
            if not records:
                return []
            response = client.table("detections").insert(records).execute()
            return response.data or []
        except Exception as exc:
            logger.exception("Database error saving detections for %s: %s", document_id, exc)
            raise StorageServiceError(f"Database error saving detections: {exc}") from exc

    def replace_associations(
        self,
        document_id: str,
        records: List[Dict[str, Any]],
    ) -> List[Dict[str, Any]]:
        """Replace stored detection-to-OCR association records for a document."""
        client = self._get_client()
        try:
            client.table("associations").delete().eq("document_id", document_id).execute()
            if not records:
                return []
            response = client.table("associations").insert(records).execute()
            return response.data or []
        except Exception as exc:
            logger.exception("Database error saving associations for %s: %s", document_id, exc)
            raise StorageServiceError(f"Database error saving associations: {exc}") from exc

    def get_extraction(self, document_id: str) -> Dict[str, List[Dict[str, Any]]]:
        """Fetch stored detections, OCR texts, and associations for a document."""
        client = self._get_client()
        try:
            detections = (
                client.table("detections")
                .select("*")
                .eq("document_id", document_id)
                .order("page_number", desc=False)
                .execute()
            ).data or []
            ocr_texts = (
                client.table("ocr_texts")
                .select("*")
                .eq("document_id", document_id)
                .order("page_number", desc=False)
                .execute()
            ).data or []
            associations = (
                client.table("associations")
                .select("*")
                .eq("document_id", document_id)
                .order("page_number", desc=False)
                .execute()
            ).data or []
            return {
                "detections": detections,
                "ocr_texts": ocr_texts,
                "associations": associations,
            }
        except Exception as exc:
            logger.exception("Database error fetching extraction for %s: %s", document_id, exc)
            raise StorageServiceError(f"Database error fetching extraction: {exc}") from exc

    def get_messages(self, document_id: str) -> List[Dict[str, Any]]:
        """Fetch persisted chat messages for a document in chronological order."""
        client = self._get_client()
        try:
            response = (
                client.table("chat_messages")
                .select("*")
                .eq("document_id", document_id)
                .order("created_at", desc=False)
                .execute()
            )
            return response.data or []
        except Exception as exc:
            logger.exception("Database error fetching messages for %s: %s", document_id, exc)
            raise StorageServiceError(f"Database error fetching messages: {exc}") from exc

    def create_chat_message(self, record: Dict[str, Any]) -> Dict[str, Any]:
        """Persist a chat message (user or assistant) to public.chat_messages."""
        client = self._get_client()
        try:
            response = client.table("chat_messages").insert(record).execute()
            if not response.data:
                raise StorageServiceError("Insert into chat_messages returned no data.")
            return response.data[0]
        except StorageServiceError:
            raise
        except Exception as exc:
            logger.exception("Database error saving chat message: %s", exc)
            raise StorageServiceError(f"Database error saving chat message: {exc}") from exc


def get_supabase_service() -> SupabaseService:
    """FastAPI dependency returning a SupabaseService instance."""
    return SupabaseService(get_settings())

