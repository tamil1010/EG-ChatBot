"""FastAPI application entry point for Engineering Drawing Chatbot."""

import logging

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import get_settings
from app.routers import chat, documents
from app.schemas import HealthResponse

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s | %(levelname)s | %(name)s | %(message)s",
)
logger = logging.getLogger(__name__)


def create_app() -> FastAPI:
    """Create and configure the FastAPI application."""
    settings = get_settings()

    app = FastAPI(
        title="Engineering Drawing Chatbot API",
        description=(
            "Upload engineering drawings (PDF, JPG, PNG), extract components and text, "
            "and ask evidence-grounded questions."
        ),
        version="0.1.0",
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    app.include_router(documents.router)
    app.include_router(chat.router)

    @app.get("/api/health", response_model=HealthResponse, tags=["health"])
    async def health_check() -> HealthResponse:
        return HealthResponse(
            status="ok",
            phase=6,
            supabase_configured=settings.is_supabase_configured,
        )

    logger.info(
        "Engineering Drawing Chatbot API initialized (Phase 6, supabase_configured=%s)",
        settings.is_supabase_configured,
    )
    return app


app = create_app()

