# Engineering Drawing Chatbot

A full-stack web application where users upload engineering drawings (`PDF`, `JPG`, or `PNG`) and ask natural-language questions answered strictly from visual and extracted evidence.

## Project Structure

```text
.
├── backend/
│   ├── app/
│   │   ├── main.py              # FastAPI app, CORS, logging, health check
│   │   ├── config.py            # Environment-backed settings
│   │   ├── schemas.py           # Pydantic request/response models
│   │   ├── routers/
│   │   │   ├── documents.py     # Upload, status, list, pages, extraction, messages, reprocess
│   │   │   └── chat.py          # Grounded Q&A endpoint (POST /api/chat)
│   │   └── services/
│   │       ├── storage.py       # Supabase Storage (originals) & PostgreSQL CRUD
│   │       ├── pipeline.py      # Background processing orchestrator
│   │       ├── pdf.py           # PyMuPDF PDF-to-image conversion & normalization
│   │       ├── preprocess.py    # OpenCV grayscale, denoising, CLAHE, thresholding
│   │       ├── ocr.py           # PaddleOCR text, bbox & confidence extraction
│   │       ├── detector.py      # Pluggable Ultralytics YOLO component detection
│   │       ├── association.py   # Nearest-neighbor bounding-box label association
│   │       ├── rag.py           # Evidence retrieval over stored drawing data
│   │       └── vlm.py           # Configurable Vision Language Model answering
│   ├── weights/                 # Place custom Colab YOLO weights (best.pt) here
│   └── tests/
├── frontend/                    # React (Vite) + Tailwind CSS UI (Upload, Chat, History)
├── sql/
│   └── 001_initial_schema.sql   # Supabase PostgreSQL schema, grants & Storage bucket
├── .env.example
├── pyrightconfig.json
├── requirements.txt
└── README.md
```

## Build Phases (All 6 Phases Complete)

- **Phase 1:** Project skeleton, Supabase PostgreSQL schema & private Storage bucket, upload validation, and Upload UI.
- **Phase 2:** PyMuPDF PDF-to-image conversion and OpenCV preprocessing.
- **Phase 3:** PaddleOCR text extraction and `ocr_texts` PostgreSQL storage.
- **Phase 4:** Pluggable Ultralytics YOLO detection (supporting custom Google Colab `.pt`/`.onnx` weights) and bounding-box label association.
- **Phase 5:** RAG retrieval and configurable VLM answering (`openai`, `openai_compatible`, `gemini`, `anthropic`) with cited evidence, bounding-box highlights, and `chat_messages` persistence.
- **Phase 6:** Full split-layout Drawing Viewer (zoom, pan, Original vs. OpenCV Cleaned toggle, YOLO/OCR overlays, clickable evidence highlights), History reopening saved chats, and error/uncertainty states.

---

## Local Setup

### 1. Supabase Setup
1. Create a project at [supabase.com](https://supabase.com).
2. Open **SQL Editor → New query** and run [`sql/001_initial_schema.sql`](sql/001_initial_schema.sql).
3. Copy `.env.example` to `.env` in the repository root and set:
   - `SUPABASE_URL` (project base URL, e.g. `https://xxxx.supabase.co`, **without** `/rest/v1/`)
   - `SUPABASE_KEY` (`sb_secret_...` or legacy `service_role` key)

### 2. Custom YOLO Weights (Google Colab)
1. Download `best.pt` from your Colab training run (`runs/detect/train/weights/best.pt`).
2. Save it to `backend/weights/best.pt` and set in `.env`:
   ```env
   YOLO_WEIGHTS_PATH=backend/weights/best.pt
   YOLO_CONFIDENCE_THRESHOLD=0.25
   ```
   *(If `best.pt` is not present yet, the detector falls back to pretrained `yolov8n.pt`.)*

### 3. Vision Language Model (`.env`)
Set your preferred VLM provider and API key in `.env`:
```env
# Supported: openai | openai_compatible | gemini | anthropic
VLM_PROVIDER=openai
VLM_API_KEY=your-api-key
VLM_MODEL=gpt-4o-mini
VLM_BASE_URL=
```

### 4. Backend Setup (Python 3.12 recommended for PaddlePaddle + Ultralytics)
```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install --upgrade pip
.\.venv\Scripts\python.exe -m pip install -r requirements.txt

cd backend
..\.venv\Scripts\uvicorn.exe app.main:app --reload --host 0.0.0.0 --port 8000
```

### 5. Frontend Setup (Node.js 18+)
```powershell
cd frontend
npm install
npm run dev
```
Open `http://localhost:5173`.
