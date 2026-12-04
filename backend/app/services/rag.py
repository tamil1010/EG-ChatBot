"""RAG retrieval service over stored drawing extractions (Phase 5)."""


def retrieve_drawing_context(document_id: str, question: str, page_number: int | None = None) -> dict:
    """Retrieve relevant page images, detections, OCR text, and associations. Implemented in Phase 5."""
    raise NotImplementedError("RAG retrieval will be implemented in Phase 5.")

