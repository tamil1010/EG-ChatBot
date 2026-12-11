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
│   │   │   ├── documents.py     # Upload, status, list, pages, extraction, messages
│   │   │   └── chat.py          # Drawing Q&A endpoint (Phase 5)
│   │   └── services/
│   │       ├── storage.py       # Supabase Storage (originals) & PostgreSQL CRUD
│   │       ├── pipeline.py      # Background processing orchestrator
│   │       ├── pdf.py           # Phase 2: PyMuPDF conversion
│   │       ├── preprocess.py    # Phase 2: OpenCV image preprocessing
│   │       ├── ocr.py           # Phase 3: PaddleOCR text extraction
│   │       ├── detector.py      # Phase 4: Pluggable YOLO component detection
│   │       ├── association.py   # Phase 4: Detection-to-OCR label linking
│   │       ├── rag.py           # Phase 5: Evidence retrieval
│   │       └── vlm.py           # Phase 5: Vision Language Model answering
│   └── tests/
│       └── test_phase1_upload.py
├── frontend/                    # React (Vite) + Tailwind CSS UI
├── sql/
│   └── 001_initial_schema.sql   # Supabase PostgreSQL schema & Storage bucket
├── .env.example
├── requirements.txt
└── README.md
```

## Build Phases

- **Phase 1 (Current):** Project skeleton, Supabase PostgreSQL schema & Storage bucket, file validation, original file upload, background task skeleton, and Upload UI.
- **Phase 2:** PyMuPDF PDF-to-image conversion and OpenCV preprocessing.
- **Phase 3:** PaddleOCR extraction and storage.
- **Phase 4:** Pluggable YOLO component detection and bounding-box label association.
- **Phase 5:** RAG retrieval and VLM question answering with cited evidence.
- **Phase 6:** Full React Drawing Viewer (zoom/pan/overlays), History, and uncertainty/error states.

---

## Local Setup (Phase 1)

### 1. Supabase Setup
1. Create a project at [supabase.com](https://supabase.com).
2. Open the **SQL Editor** in your Supabase dashboard and run [`sql/001_initial_schema.sql`](sql/001_initial_schema.sql).
   - This creates the `documents`, `pages`, `detections`, `ocr_texts`, `associations`, and `chat_messages` tables, indexes, and the private `engineering-drawings` Storage bucket.
3. Copy `.env.example` to `.env` in the repository root and set:
   - `SUPABASE_URL`
   - `SUPABASE_KEY` (use your **Service Role** key for backend server access, or configure Storage/table RLS policies if using the anon key).

### 2. Backend Setup (FastAPI)
```bash
python -m venv .venv
# Windows PowerShell:
.venv\Scripts\Activate.ps1
# macOS/Linux:
# source .venv/bin/activate

pip install -r requirements.txt
cd backend
uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

Verify the API is running:
- Open `http://localhost:8000/docs` for Swagger UI
- Or check `GET http://localhost:8000/api/health`

### 3. Frontend Setup (React + Vite + Tailwind CSS)
Uses only `react`, `react-dom`, and `lucide-react` (plus Vite and Tailwind CSS for tooling). Requires **Node.js 18+** and `npm`:
```bash
cd frontend
npm install
npm run dev
```
Open `http://localhost:5173`. Vite proxies `/api/*` requests to `http://localhost:8000` (configured in `frontend/vite.config.js`).

#### Expected Backend Endpoints
| Method & Path | Purpose |
| --- | --- |
| `GET /api/health` | Backend health check |
| `POST /api/documents` | Upload PDF/JPG/PNG (`multipart/form-data`, field `file`) |
| `GET /api/documents` | List uploaded drawings (newest first) |
| `GET /api/documents/{id}` | Single document metadata & status |
| `GET /api/documents/{id}/status` | Processing status polling (`uploading` → `ready`/`failed`) |
| `GET /api/documents/{id}/pages/{pageNumber}` | Page image URL and natural dimensions (`width`, `height`) |
| `GET /api/documents/{id}/extraction` | Stored YOLO detections, PaddleOCR texts, and associations |
| `GET /api/documents/{id}/messages` | Persisted chat history for a document |
| `POST /api/chat` | Ask a question (`{ document_id, question, page_number }`) |

