"""Pydantic request and response schemas for the Engineering Drawing Chatbot API."""

from datetime import datetime
from enum import Enum
from typing import Any, Dict, List, Optional
from uuid import UUID

from pydantic import BaseModel, Field


class DocumentStatus(str, Enum):
    """Lifecycle states of an uploaded engineering drawing."""

    UPLOADING = "uploading"
    UPLOADED = "uploaded"
    CONVERTING = "converting"
    PREPROCESSING = "preprocessing"
    DETECTING = "detecting"
    READING_TEXT = "reading_text"
    ASSOCIATING = "associating"
    READY = "ready"
    FAILED = "failed"


class BoundingBox(BaseModel):
    """2D bounding box in page pixel coordinates."""

    x1: float
    y1: float
    x2: float
    y2: float


class DocumentResponse(BaseModel):
    """Metadata and current status of an engineering drawing document."""

    id: UUID
    filename: str
    original_filename: str
    file_type: str
    mime_type: str
    file_size_bytes: int
    storage_bucket: str
    storage_path: str
    status: DocumentStatus
    status_message: Optional[str] = None
    error_message: Optional[str] = None
    page_count: int = 0
    created_at: datetime
    updated_at: datetime
    original_file_url: Optional[str] = None


class DocumentListResponse(BaseModel):
    """List of uploaded documents."""

    documents: List[DocumentResponse]
    total: int


class DocumentStatusResponse(BaseModel):
    """Status polling response for a document."""

    id: UUID
    status: DocumentStatus
    status_message: Optional[str] = None
    error_message: Optional[str] = None
    page_count: int = 0
    updated_at: datetime


class PageInfoResponse(BaseModel):
    """Response for a document page image URL lookup."""

    document_id: UUID
    page_number: int
    image_url: str
    width: Optional[int] = None
    height: Optional[int] = None


class DetectionItem(BaseModel):
    """Single YOLO component detection."""

    id: UUID
    document_id: UUID
    page_number: int
    label: str
    confidence: float
    bbox: BoundingBox
    model_name: Optional[str] = None


class OcrTextItem(BaseModel):
    """Single PaddleOCR text extraction result."""

    id: UUID
    document_id: UUID
    page_number: int
    text: str
    confidence: float
    bbox: BoundingBox
    polygon: Optional[List[List[float]]] = None


class AssociationItem(BaseModel):
    """Link between a detected component and its nearest OCR label."""

    id: UUID
    document_id: UUID
    page_number: int
    detection_id: UUID
    ocr_text_id: UUID
    distance: float
    confidence: float


class ExtractionResponse(BaseModel):
    """All extracted detections, OCR text, and component-label associations."""

    document_id: UUID
    detections: List[DetectionItem] = Field(default_factory=list)
    ocr_texts: List[OcrTextItem] = Field(default_factory=list)
    associations: List[AssociationItem] = Field(default_factory=list)


class EvidenceItem(BaseModel):
    """A single piece of cited evidence backing a chat answer."""

    kind: str  # "detection" | "ocr" | "association" | "visual"
    id: Optional[str] = None
    page_number: int = 1
    label: str
    confidence: Optional[float] = None
    bbox: Optional[BoundingBox] = None


class HighlightBox(BaseModel):
    """Bounding box to highlight on the drawing viewer."""

    page_number: int = 1
    kind: str  # "detection" | "ocr"
    label: str
    bbox: BoundingBox


class ChatRequest(BaseModel):
    """User question about a specific uploaded document."""

    document_id: UUID
    question: str = Field(..., min_length=1, max_length=2000)
    page_number: Optional[int] = Field(default=None, ge=1)


class ChatResponse(BaseModel):
    """Grounded answer with cited evidence and highlight boxes."""

    message_id: UUID
    document_id: UUID
    question: str
    answer: str
    is_uncertain: bool = False
    evidence: List[EvidenceItem] = Field(default_factory=list)
    highlight_boxes: List[HighlightBox] = Field(default_factory=list)
    created_at: datetime


class ChatMessageItem(BaseModel):
    """Persisted chat message record."""

    id: UUID
    document_id: UUID
    role: str
    content: str
    evidence: List[Dict[str, Any]] = Field(default_factory=list)
    highlight_boxes: List[Dict[str, Any]] = Field(default_factory=list)
    is_uncertain: bool = False
    created_at: datetime


class ChatMessagesResponse(BaseModel):
    """Chat history for a document."""

    document_id: UUID
    messages: List[ChatMessageItem] = Field(default_factory=list)


class HealthResponse(BaseModel):
    """Health check response."""

    status: str
    phase: int
    supabase_configured: bool

