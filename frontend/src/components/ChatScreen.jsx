import { useEffect, useMemo, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Eye,
  FileSearch,
  Loader2,
  MessageSquareText,
  RefreshCw,
  RotateCcw,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import {
  getDocumentExtraction,
  getDocumentPage,
  getDocumentStatus,
  getPageImageUrl,
  reprocessDocument,
} from "../api/client";

export default function ChatScreen({ selectedDocument, onDocumentUpdated, onGoToUpload }) {
  const [doc, setDoc] = useState(selectedDocument || null);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageInfo, setPageInfo] = useState(null);
  const [variant, setVariant] = useState("raw");
  const [extraction, setExtraction] = useState({
    detections: [],
    ocr_texts: [],
    associations: [],
  });
  const [showOcrBoxes, setShowOcrBoxes] = useState(true);
  const [showYoloBoxes, setShowYoloBoxes] = useState(true);
  const [selectedBoxId, setSelectedBoxId] = useState(null);
  const [ocrSearch, setOcrSearch] = useState("");
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const [dragOrigin, setDragOrigin] = useState({ x: 0, y: 0 });
  const [loadingViewer, setLoadingViewer] = useState(false);
  const [viewerError, setViewerError] = useState("");
  const [reprocessing, setReprocessing] = useState(false);

  useEffect(() => {
    setDoc(selectedDocument || null);
    setCurrentPage(1);
    setSelectedBoxId(null);
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, [selectedDocument?.id]);

  // Poll if document is still processing
  useEffect(() => {
    if (!doc?.id) return;
    const terminal = new Set(["uploaded", "ready", "failed"]);
    if (terminal.has(doc.status)) return;

    let cancelled = false;
    const timer = setInterval(async () => {
      try {
        const statusData = await getDocumentStatus(doc.id);
        if (cancelled) return;
        const nextDoc = { ...doc, ...statusData };
        setDoc(nextDoc);
        if (statusData.status !== doc.status) {
          onDocumentUpdated?.(nextDoc);
        }
      } catch {
        // Ignore transient polling errors
      }
    }, 1500);

    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [doc?.id, doc?.status]);

  // Load page metadata and extraction whenever doc becomes ready or page changes
  useEffect(() => {
    if (!doc?.id) return;
    if (doc.status !== "ready" && (doc.page_count || 0) === 0) {
      setPageInfo(null);
      setExtraction({ detections: [], ocr_texts: [], associations: [] });
      return;
    }

    let cancelled = false;
    async function load() {
      setLoadingViewer(true);
      setViewerError("");
      try {
        const [pInfo, ext] = await Promise.all([
          getDocumentPage(doc.id, currentPage),
          getDocumentExtraction(doc.id),
        ]);
        if (!cancelled) {
          setPageInfo(pInfo);
          setExtraction(ext);
        }
      } catch (err) {
        if (!cancelled) {
          setViewerError(err.message || "Could not load rendered page.");
        }
      } finally {
        if (!cancelled) {
          setLoadingViewer(false);
        }
      }
    }

    load();
    return () => {
      cancelled = true;
    };
  }, [doc?.id, doc?.status, doc?.page_count, currentPage]);

  const pageOcrTexts = useMemo(
    () =>
      (extraction.ocr_texts || []).filter((item) => item.page_number === currentPage),
    [extraction.ocr_texts, currentPage]
  );

  const pageDetections = useMemo(
    () =>
      (extraction.detections || []).filter((item) => item.page_number === currentPage),
    [extraction.detections, currentPage]
  );

  const filteredOcrTexts = useMemo(() => {
    const q = ocrSearch.trim().toLowerCase();
    if (!q) return pageOcrTexts;
    return pageOcrTexts.filter((item) => item.text.toLowerCase().includes(q));
  }, [pageOcrTexts, ocrSearch]);

  async function handleReprocess() {
    if (!doc?.id || reprocessing) return;
    setReprocessing(true);
    setViewerError("");
    try {
      const updated = await reprocessDocument(doc.id);
      setDoc((prev) => ({ ...prev, ...updated }));
    } catch (err) {
      setViewerError(err.message || "Reprocessing failed.");
    } finally {
      setReprocessing(false);
    }
  }

  function handleMouseDown(e) {
    if (e.button !== 0) return;
    setDragging(true);
    setDragOrigin({ x: e.clientX - pan.x, y: e.clientY - pan.y });
  }

  function handleMouseMove(e) {
    if (!dragging) return;
    setPan({ x: e.clientX - dragOrigin.x, y: e.clientY - dragOrigin.y });
  }

  function handleMouseUp() {
    setDragging(false);
  }

  if (!doc) {
    return (
      <div className="mx-auto max-w-3xl rounded-2xl bg-white p-10 text-center shadow-card">
        <FileSearch className="mx-auto mb-3 h-10 w-10 text-brandBlue" />
        <h2 className="font-heading text-2xl font-bold text-navy">
          No Drawing Selected
        </h2>
        <p className="mt-2 text-sm text-slate-600">
          Upload a PDF, JPG, or PNG drawing or open an existing one from History to inspect
          preprocessed pages and extracted text.
        </p>
        <button
          type="button"
          onClick={onGoToUpload}
          className="mt-5 rounded-xl bg-brandBlue px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-navy"
        >
          Go to Upload
        </button>
      </div>
    );
  }

  const totalPages = Math.max(doc.page_count || 0, 1);
  const imageSrc = pageInfo ? getPageImageUrl(doc.id, currentPage, variant) : "";

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      {/* Left: Drawing Viewer */}
      <div className="flex flex-col rounded-2xl bg-white p-4 shadow-card sm:p-5 lg:col-span-7">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div>
            <h2 className="font-heading text-lg font-bold text-navy">
              {doc.original_filename}
            </h2>
            <p className="text-xs text-slate-500">
              Status: <span className="font-semibold uppercase">{doc.status}</span>
              {pageInfo?.width && pageInfo?.height
                ? ` • ${pageInfo.width}×${pageInfo.height}px`
                : ""}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Raw vs Preprocessed toggle */}
            <div className="flex rounded-lg bg-surface p-0.5 text-xs font-semibold">
              <button
                type="button"
                onClick={() => setVariant("raw")}
                className={`rounded-md px-2.5 py-1 transition ${
                  variant === "raw" ? "bg-navy text-white" : "text-slate-600"
                }`}
              >
                Original Page
              </button>
              <button
                type="button"
                onClick={() => setVariant("preprocessed")}
                className={`rounded-md px-2.5 py-1 transition ${
                  variant === "preprocessed" ? "bg-navy text-white" : "text-slate-600"
                }`}
              >
                OpenCV Cleaned
              </button>
            </div>

            {/* Overlay toggles */}
            <button
              type="button"
              onClick={() => setShowOcrBoxes((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                showOcrBoxes
                  ? "border-brandBlue bg-brandBlue/10 text-brandBlue"
                  : "border-slate-200 text-slate-500"
              }`}
            >
              <Eye className="h-3.5 w-3.5" />
              <span>OCR ({pageOcrTexts.length})</span>
            </button>

            <button
              type="button"
              onClick={() => setShowYoloBoxes((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                showYoloBoxes
                  ? "border-accent bg-amber-50 text-navy"
                  : "border-slate-200 text-slate-500"
              }`}
            >
              <Eye className="h-3.5 w-3.5" />
              <span>YOLO ({pageDetections.length})</span>
            </button>
          </div>
        </div>

        {/* Viewer Controls */}
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.4, +(z - 0.2).toFixed(2)))}
              className="rounded-lg border border-slate-200 p-1.5 text-navy hover:bg-surface"
              title="Zoom Out"
            >
              <ZoomOut className="h-4 w-4" />
            </button>
            <span className="min-w-[48px] text-center font-semibold text-navy">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(4, +(z + 0.2).toFixed(2)))}
              className="rounded-lg border border-slate-200 p-1.5 text-navy hover:bg-surface"
              title="Zoom In"
            >
              <ZoomIn className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                setZoom(1);
                setPan({ x: 0, y: 0 });
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1.5 text-navy hover:bg-surface"
              title="Reset View"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Reset</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            {totalPages > 1 && (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={currentPage <= 1}
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  className="rounded-lg border border-slate-200 p-1 disabled:opacity-40"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <span className="px-1 font-semibold">
                  Page {currentPage} / {totalPages}
                </span>
                <button
                  type="button"
                  disabled={currentPage >= totalPages}
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  className="rounded-lg border border-slate-200 p-1 disabled:opacity-40"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={handleReprocess}
              disabled={reprocessing}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 font-semibold text-navy hover:bg-surface disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${reprocessing ? "animate-spin" : ""}`} />
              <span>Reprocess</span>
            </button>
          </div>
        </div>

        {/* Canvas viewport */}
        <div
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUp}
          onMouseLeave={handleMouseUp}
          className={`relative flex h-[520px] items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-slate-100 select-none ${
            dragging ? "cursor-grabbing" : "cursor-grab"
          }`}
        >
          {loadingViewer ? (
            <div className="flex flex-col items-center gap-2 text-sm text-slate-600">
              <Loader2 className="h-6 w-6 animate-spin text-brandBlue" />
              <span>Loading drawing page...</span>
            </div>
          ) : doc.status === "uploaded" ? (
            <div className="max-w-sm p-6 text-center">
              <p className="font-semibold text-navy">
                This drawing was uploaded in Phase 1.
              </p>
              <p className="mt-1 text-xs text-slate-600">
                Click below to run Phase 2–3 processing (PyMuPDF, OpenCV, PaddleOCR).
              </p>
              <button
                type="button"
                onClick={handleReprocess}
                disabled={reprocessing}
                className="mt-4 rounded-xl bg-brandBlue px-4 py-2 text-xs font-semibold text-white hover:bg-navy"
              >
                Run Phase 2–3 Processing
              </button>
            </div>
          ) : doc.status !== "ready" && !pageInfo ? (
            <div className="flex flex-col items-center gap-2 p-6 text-center text-sm text-slate-600">
              {doc.status === "failed" ? (
                <p className="font-semibold text-red-700">
                  {doc.error_message || "Processing failed."}
                </p>
              ) : (
                <>
                  <Loader2 className="h-6 w-6 animate-spin text-accent" />
                  <p>{doc.status_message || `Processing (${doc.status})...`}</p>
                </>
              )}
            </div>
          ) : viewerError ? (
            <p className="p-6 text-center text-sm text-red-700">{viewerError}</p>
          ) : imageSrc ? (
            <div
              style={{
                transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
                transformOrigin: "center center",
              }}
              className="relative inline-block transition-transform duration-75"
            >
              <img
                src={imageSrc}
                alt={`${doc.original_filename} page ${currentPage}`}
                draggable={false}
                className="max-h-[480px] max-w-full rounded shadow-sm"
              />
              {pageInfo?.width && pageInfo?.height && (
                <svg
                  viewBox={`0 0 ${pageInfo.width} ${pageInfo.height}`}
                  className="pointer-events-none absolute inset-0 h-full w-full"
                  preserveAspectRatio="none"
                >
                  {showOcrBoxes &&
                    pageOcrTexts.map((ocr) => {
                      const isHighlighted = selectedBoxId === ocr.id;
                      const w = Math.max(2, ocr.bbox.x2 - ocr.bbox.x1);
                      const h = Math.max(2, ocr.bbox.y2 - ocr.bbox.y1);
                      return (
                        <g key={ocr.id}>
                          <rect
                            x={ocr.bbox.x1}
                            y={ocr.bbox.y1}
                            width={w}
                            height={h}
                            fill={
                              isHighlighted
                                ? "rgba(242, 163, 58, 0.28)"
                                : "rgba(31, 111, 178, 0.08)"
                            }
                            stroke={isHighlighted ? "#F2A33A" : "#1F6FB2"}
                            strokeWidth={isHighlighted ? 5 : 2.5}
                          />
                        </g>
                      );
                    })}

                  {showYoloBoxes &&
                    pageDetections.map((det) => {
                      const isHighlighted = selectedBoxId === det.id;
                      const w = Math.max(4, det.bbox.x2 - det.bbox.x1);
                      const h = Math.max(4, det.bbox.y2 - det.bbox.y1);
                      return (
                        <rect
                          key={det.id}
                          x={det.bbox.x1}
                          y={det.bbox.y1}
                          width={w}
                          height={h}
                          fill="rgba(242, 163, 58, 0.14)"
                          stroke="#F2A33A"
                          strokeWidth={isHighlighted ? 6 : 3}
                        />
                      );
                    })}
                </svg>
              )}
            </div>
          ) : null}
        </div>
      </div>

      {/* Right: Extracted OCR Results + Phase 5 Q&A Preview */}
      <div className="flex flex-col gap-5 lg:col-span-5">
        <div className="rounded-2xl bg-white p-5 shadow-card">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h3 className="font-heading text-lg font-bold text-navy">
              Extracted Text &amp; Dimensions ({pageOcrTexts.length})
            </h3>
            <span className="rounded-full bg-surface px-2.5 py-0.5 text-xs font-semibold text-brandBlue">
              PaddleOCR
            </span>
          </div>

          <input
            type="text"
            value={ocrSearch}
            onChange={(e) => setOcrSearch(e.target.value)}
            placeholder="Filter extracted text (e.g. P-101, Ø150, mm)..."
            className="mb-3 w-full rounded-xl border border-slate-200 bg-surface/60 px-3.5 py-2 text-sm text-navy outline-none focus:border-brandBlue"
          />

          <div className="max-h-[300px] space-y-2 overflow-y-auto pr-1">
            {filteredOcrTexts.length === 0 ? (
              <p className="rounded-xl bg-surface p-4 text-center text-xs text-slate-500">
                {doc.status === "ready"
                  ? "No matching OCR text found on this page."
                  : "OCR extraction results will appear here once processing completes."}
              </p>
            ) : (
              filteredOcrTexts.map((ocr) => {
                const isSelected = selectedBoxId === ocr.id;
                return (
                  <button
                    key={ocr.id}
                    type="button"
                    onClick={() =>
                      setSelectedBoxId((prev) => (prev === ocr.id ? null : ocr.id))
                    }
                    className={`flex w-full items-center justify-between rounded-xl border px-3.5 py-2.5 text-left text-sm transition ${
                      isSelected
                        ? "border-accent bg-amber-50"
                        : "border-slate-100 bg-surface/50 hover:border-brandBlue/40"
                    }`}
                  >
                    <span className="font-mono font-semibold text-navy">
                      {ocr.text}
                    </span>
                    <span className="ml-2 shrink-0 rounded-full bg-white px-2 py-0.5 text-xs font-semibold text-slate-600 shadow-sm">
                      {(ocr.confidence * 100).toFixed(0)}%
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>

        <div className="rounded-2xl bg-white p-5 shadow-card">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent/20 text-navy">
              <MessageSquareText className="h-5 w-5" />
            </div>
            <div>
              <h3 className="font-heading text-base font-bold text-navy">
                Drawing Q&amp;A (Phase 5)
              </h3>
              <p className="mt-1 text-xs text-slate-600">
                YOLO component detection &amp; label association will be added in Phase 4,
                and natural-language Q&amp;A with RAG + Vision Language Model in Phase 5.
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
