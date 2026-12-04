"""Application configuration loaded from environment variables."""

from functools import lru_cache
from pathlib import Path
from typing import List

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


# Resolve repository root (.env lives at repo root by default)
REPO_ROOT = Path(__file__).resolve().parents[2]
DEFAULT_ENV_FILE = REPO_ROOT / ".env"


class Settings(BaseSettings):
    """Centralized settings backed by environment variables / .env."""

    model_config = SettingsConfigDict(
        env_file=str(DEFAULT_ENV_FILE),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_env: str = Field(default="development", alias="APP_ENV")
    backend_host: str = Field(default="0.0.0.0", alias="BACKEND_HOST")
    backend_port: int = Field(default=8000, alias="BACKEND_PORT")
    cors_origins_raw: str = Field(
        default="http://localhost:5173,http://127.0.0.1:5173",
        alias="CORS_ORIGINS",
    )
    max_upload_size_mb: int = Field(default=25, alias="MAX_UPLOAD_SIZE_MB")
    processed_data_dir: str = Field(
        default="backend/data/processed",
        alias="PROCESSED_DATA_DIR",
    )

    # Supabase configuration (Database + Original File Storage)
    supabase_url: str = Field(default="", alias="SUPABASE_URL")
    supabase_key: str = Field(default="", alias="SUPABASE_KEY")
    supabase_storage_bucket: str = Field(
        default="engineering-drawings",
        alias="SUPABASE_STORAGE_BUCKET",
    )

    # Phase 3: PaddleOCR
    ocr_lang: str = Field(default="en", alias="OCR_LANG")
    ocr_use_angle_cls: bool = Field(default=True, alias="OCR_USE_ANGLE_CLS")

    # Phase 4: YOLO Object Detection
    yolo_weights_path: str = Field(
        default="backend/weights/best.pt",
        alias="YOLO_WEIGHTS_PATH",
    )
    yolo_fallback_weights: str = Field(
        default="yolov8n.pt",
        alias="YOLO_FALLBACK_WEIGHTS",
    )
    yolo_confidence_threshold: float = Field(
        default=0.25,
        alias="YOLO_CONFIDENCE_THRESHOLD",
    )
    yolo_iou_threshold: float = Field(
        default=0.45,
        alias="YOLO_IOU_THRESHOLD",
    )

    # Phase 5: Vision Language Model
    vlm_provider: str = Field(default="openai", alias="VLM_PROVIDER")
    vlm_api_key: str = Field(default="", alias="VLM_API_KEY")
    vlm_model: str = Field(default="gpt-4o-mini", alias="VLM_MODEL")
    vlm_base_url: str = Field(default="", alias="VLM_BASE_URL")

    @property
    def cors_origins(self) -> List[str]:
        """Parse comma-separated CORS origins."""
        return [
            origin.strip()
            for origin in self.cors_origins_raw.split(",")
            if origin.strip()
        ]

    @property
    def max_upload_size_bytes(self) -> int:
        """Maximum allowed upload size in bytes."""
        return self.max_upload_size_mb * 1024 * 1024

    @property
    def resolved_processed_dir(self) -> Path:
        """Absolute path for locally cached processed page images."""
        path = Path(self.processed_data_dir)
        if not path.is_absolute():
            path = REPO_ROOT / path
        return path

    @property
    def resolved_yolo_weights_path(self) -> Path:
        """Resolve configured YOLO weights path relative to repository root."""
        path = Path(self.yolo_weights_path)
        if not path.is_absolute():
            path = REPO_ROOT / path
        return path

    @property
    def is_supabase_configured(self) -> bool:
        """Return True when real Supabase credentials appear to be configured."""
        return (
            bool(self.supabase_url.strip())
            and bool(self.supabase_key.strip())
            and "your-project-ref" not in self.supabase_url
            and "your-supabase" not in self.supabase_key
        )


@lru_cache
def get_settings() -> Settings:
    """Return cached application settings instance."""
    return Settings()

