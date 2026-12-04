"""Vision Language Model answering service (Phase 5)."""

SYSTEM_PROMPT = (
    "Answer only from the provided drawing and evidence. "
    "Cite which labels or detections support the answer. "
    "If unclear or missing, say you are not sure."
)


def answer_with_vlm(question: str, page_image_path: str, evidence_context: dict) -> dict:
    """Send question, page image, and evidence to configured VLM provider. Implemented in Phase 5."""
    raise NotImplementedError("VLM integration will be implemented in Phase 5.")

