"""Chat Q&A endpoint (implemented with RAG + VLM in Phase 5)."""

from fastapi import APIRouter, HTTPException, status

from app.schemas import ChatRequest, ChatResponse

router = APIRouter(prefix="/api/chat", tags=["chat"])


@router.post(
    "",
    response_model=ChatResponse,
    summary="Ask a natural-language question about an uploaded drawing",
)
async def ask_drawing_question(payload: ChatRequest) -> ChatResponse:
    """Answer questions using RAG + VLM grounded in drawing evidence (Phase 5)."""
    raise HTTPException(
        status_code=status.HTTP_501_NOT_IMPLEMENTED,
        detail=(
            "Drawing Q&A with RAG and Vision Language Model will be implemented in Phase 5."
        ),
    )

