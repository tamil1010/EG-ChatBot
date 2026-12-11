-- ============================================================================
-- Engineering Drawing Chatbot - Initial Supabase PostgreSQL Migration
-- Run this in your Supabase SQL Editor before starting the backend.
-- ============================================================================

-- Enable UUID generation extension if not already enabled
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ----------------------------------------------------------------------------
-- 1. documents: Stores metadata and processing lifecycle for uploaded drawings
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.documents (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    filename TEXT NOT NULL,
    original_filename TEXT NOT NULL,
    file_type TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    file_size_bytes BIGINT NOT NULL,
    storage_bucket TEXT NOT NULL,
    storage_path TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'uploading'
        CHECK (status IN (
            'uploading',
            'uploaded',
            'converting',
            'preprocessing',
            'detecting',
            'reading_text',
            'associating',
            'ready',
            'failed'
        )),
    status_message TEXT,
    error_message TEXT,
    page_count INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_documents_created_at ON public.documents (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_documents_status ON public.documents (status);

-- ----------------------------------------------------------------------------
-- 2. pages: Stores converted & preprocessed page image metadata per document
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.pages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    document_id UUID NOT NULL REFERENCES public.documents(id) ON DELETE CASCADE,
    page_number INTEGER NOT NULL,
    raw_image_path TEXT,
    preprocessed_image_path TEXT,
    width INTEGER,
    height INTEGER,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (document_id, page_number)
);

CREATE INDEX IF NOT EXISTS idx_pages_document_id ON public.pages (document_id);

-- ----------------------------------------------------------------------------
-- 3. detections: YOLO component detections (pump, valve, motor, etc.)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.detections (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    document_id UUID NOT NULL REFERENCES public.documents(id) ON DELETE CASCADE,
    page_id UUID REFERENCES public.pages(id) ON DELETE CASCADE,
    page_number INTEGER NOT NULL,
    label TEXT NOT NULL,
    confidence DOUBLE PRECISION NOT NULL,
    bbox_x1 DOUBLE PRECISION NOT NULL,
    bbox_y1 DOUBLE PRECISION NOT NULL,
    bbox_x2 DOUBLE PRECISION NOT NULL,
    bbox_y2 DOUBLE PRECISION NOT NULL,
    model_name TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_detections_document_id ON public.detections (document_id);
CREATE INDEX IF NOT EXISTS idx_detections_doc_page ON public.detections (document_id, page_number);

-- ----------------------------------------------------------------------------
-- 4. ocr_texts: PaddleOCR extracted text snippets with bounding boxes
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ocr_texts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    document_id UUID NOT NULL REFERENCES public.documents(id) ON DELETE CASCADE,
    page_id UUID REFERENCES public.pages(id) ON DELETE CASCADE,
    page_number INTEGER NOT NULL,
    text TEXT NOT NULL,
    confidence DOUBLE PRECISION NOT NULL,
    bbox_x1 DOUBLE PRECISION NOT NULL,
    bbox_y1 DOUBLE PRECISION NOT NULL,
    bbox_x2 DOUBLE PRECISION NOT NULL,
    bbox_y2 DOUBLE PRECISION NOT NULL,
    polygon JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ocr_texts_document_id ON public.ocr_texts (document_id);
CREATE INDEX IF NOT EXISTS idx_ocr_texts_doc_page ON public.ocr_texts (document_id, page_number);

-- ----------------------------------------------------------------------------
-- 5. associations: Links each detected component to its nearest OCR label
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.associations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    document_id UUID NOT NULL REFERENCES public.documents(id) ON DELETE CASCADE,
    page_number INTEGER NOT NULL,
    detection_id UUID NOT NULL REFERENCES public.detections(id) ON DELETE CASCADE,
    ocr_text_id UUID NOT NULL REFERENCES public.ocr_texts(id) ON DELETE CASCADE,
    distance DOUBLE PRECISION NOT NULL,
    confidence DOUBLE PRECISION NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_associations_document_id ON public.associations (document_id);
CREATE INDEX IF NOT EXISTS idx_associations_detection_id ON public.associations (detection_id);

-- ----------------------------------------------------------------------------
-- 6. chat_messages: Q&A conversation history and cited evidence per document
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.chat_messages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    document_id UUID NOT NULL REFERENCES public.documents(id) ON DELETE CASCADE,
    role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
    content TEXT NOT NULL,
    evidence JSONB NOT NULL DEFAULT '[]'::jsonb,
    highlight_boxes JSONB NOT NULL DEFAULT '[]'::jsonb,
    is_uncertain BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_chat_messages_document_id ON public.chat_messages (document_id);
CREATE INDEX IF NOT EXISTS idx_chat_messages_created_at ON public.chat_messages (document_id, created_at ASC);

-- ----------------------------------------------------------------------------
-- Trigger: Automatically update updated_at on documents
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_documents_updated_at ON public.documents;
CREATE TRIGGER trg_documents_updated_at
BEFORE UPDATE ON public.documents
FOR EACH ROW
EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- Supabase Storage Bucket (Original PDF / Image files only)
-- Create a private bucket named 'engineering-drawings' if it does not exist.
-- ----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public)
VALUES ('engineering-drawings', 'engineering-drawings', false)
ON CONFLICT (id) DO NOTHING;

-- ----------------------------------------------------------------------------
-- Role Grants for Backend (service_role)
-- Ensures the backend secret/service_role key can read and write all tables.
-- ----------------------------------------------------------------------------
GRANT USAGE ON SCHEMA public TO service_role;
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO service_role;
GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO service_role;

