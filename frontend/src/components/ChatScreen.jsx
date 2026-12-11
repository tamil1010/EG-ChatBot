import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Cpu,
  Eye,
  FileSearch,
  Loader2,
  MapPin,
  MessageSquareText,
  RefreshCw,
  RotateCcw,
  Send,
  Sparkles,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import {
  getDocumentExtraction,
  getDocumentMessages,
  getDocumentPage,
  getDocumentStatus,
  getPageImageUrl,
  reprocessDocument,
  sendChatQuestion,
} from "../api/client";

const SUGGESTED_QUESTIONS = [
  "What is the ID of the pump?",
  "What valves or motors are shown in this drawing?",
  "What pipe diameters or dimensions are visible?",
  "List the labeled components on this page.",
];

function boxesMatch(a, b) {
  if (!a || !b) return false;
  return (
    Math.abs(a.x1 - b.x1) < 1 &&
    Math.abs(a.y1 - b.y1) < 1 &&
    Math.abs(a.x2 - b.x2) < 1 &&
    Math.abs(a.y2 - b.y2) < 1
  );
}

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

  // Viewer toggles & highlights
  const [showOcrBoxes, setShowOcrBoxes] = useState(true);
  const [showYoloBoxes, setShowYoloBoxes] = useState(true);
  const [selectedBoxIds, setSelectedBoxIds] = useState([]);
  const [activeEvidenceHighlights, setActiveEvidenceHighlights] = useState([]);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const [dragOrigin, setDragOrigin] = useState({ x: 0, y: 0 });
  const [loadingViewer, setLoadingViewer] = useState(false);
  const [viewerError, setViewerError] = useState("");
  const [reprocessing, setReprocessing] = useState(false);

  // Right panel tabs: "chat" | "extractions"
  const [rightTab, setRightTab] = useState("chat");
  const [ocrSearch, setOcrSearch] = useState("");

  // Chat state
  const [messages, setMessages] = useState([]);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [questionInput, setQuestionInput] = useState("");
  const [sendingQuestion, setSendingQuestion] = useState(false);
  const [chatError, setChatError] = useState("");
  const chatEndRef = useRef(null);
  const viewportRef = useRef(null);

  useEffect(() => {
    setDoc(selectedDocument || null);
    setCurrentPage(1);
    setSelectedBoxIds([]);
    setActiveEvidenceHighlights([]);
    setChatError("");
    setViewerError("");
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, [selectedDocument?.id]);

  // Poll status while processing is in flight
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

  // Load persisted chat history for the selected document
  useEffect(() => {
    if (!doc?.id) {
      setMessages([]);
      return;
    }
    let cancelled = false;
    setLoadingMessages(true);
    getDocumentMessages(doc.id)
      .then((res) => {
        if (!cancelled) {
          setMessages(res.messages || []);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setMessages([]);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoadingMessages(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [doc?.id]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length, sendingQuestion]);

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

  const pageAssociations = useMemo(
    () =>
      (extraction.associations || []).filter((item) => item.page_number === currentPage),
    [extraction.associations, currentPage]
  );

  const ocrById = useMemo(() => {
    const map = new Map();
    for (const ocr of pageOcrTexts) map.set(ocr.id, ocr);
    return map;
  }, [pageOcrTexts]);

  const detById = useMemo(() => {
    const map = new Map();
    for (const det of pageDetections) map.set(det.id, det);
    return map;
  }, [pageDetections]);

  const associationByDetection = useMemo(() => {
    const map = new Map();
    for (const assoc of pageAssociations) map.set(assoc.detection_id, assoc);
    return map;
  }, [pageAssociations]);

  const filteredOcrTexts = useMemo(() => {
    const q = ocrSearch.trim().toLowerCase();
    if (!q) return pageOcrTexts;
    return pageOcrTexts.filter((item) => item.text.toLowerCase().includes(q));
  }, [pageOcrTexts, ocrSearch]);

  const pageEvidenceHighlights = useMemo(
    () =>
      activeEvidenceHighlights.filter(
        (hb) => (hb.page_number || 1) === currentPage && hb.bbox
      ),
    [activeEvidenceHighlights, currentPage]
  );

  async function handleReprocess() {
    if (!doc?.id || reprocessing) return;
    setReprocessing(true);
    setViewerError("");
    try {
      const updated = await reprocessDocument(doc.id);
      const nextDoc = { ...doc, ...updated };
      setDoc(nextDoc);
      onDocumentUpdated?.(nextDoc);
    } catch (err) {
      setViewerError(err.message || "Reprocessing failed.");
    } finally {
      setReprocessing(false);
    }
  }

  async function handleAskQuestion(rawQuestion) {
    const question = (rawQuestion ?? questionInput).trim();
    if (!question || !doc?.id || sendingQuestion) return;

    setChatError("");
    setSendingQuestion(true);
    if (!rawQuestion) {
      setQuestionInput("");
    }

    const optimisticUserMsg = {
      id: `temp-user-${Date.now()}`,
      role: "user",
      content: question,
      evidence: [],
      highlight_boxes: [],
      is_uncertain: false,
      created_at: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, optimisticUserMsg]);

    try {
      const response = await sendChatQuestion(doc.id, question);
      const assistantMsg = {
        id: response.message_id,
        role: "assistant",
        content: response.answer,
        evidence: response.evidence || [],
        highlight_boxes: response.highlight_boxes || [],
        is_uncertain: Boolean(response.is_uncertain),
        created_at: response.created_at,
      };
      setMessages((prev) => [...prev, assistantMsg]);

      if (assistantMsg.highlight_boxes.length > 0) {
        setActiveEvidenceHighlights(assistantMsg.highlight_boxes);
        const targetPage = assistantMsg.highlight_boxes[0].page_number;
        if (targetPage && targetPage !== currentPage) {
          setCurrentPage(targetPage);
        }
      }
    } catch (err) {
      setChatError(err.message || "Could not answer your question.");
      setMessages((prev) => prev.filter((m) => m.id !== optimisticUserMsg.id));
      if (!rawQuestion) {
        setQuestionInput(question);
      }
    } finally {
      setSendingQuestion(false);
    }
  }

  function handleEvidenceClick(ev, messageHighlights = []) {
    setSelectedBoxIds([]);
    if (ev.page_number && ev.page_number !== currentPage) {
      setCurrentPage(ev.page_number);
    }
    if (ev.bbox) {
      setActiveEvidenceHighlights([
        {
          page_number: ev.page_number || 1,
          kind: ev.kind,
          label: ev.label,
          bbox: ev.bbox,
        },
      ]);
    } else if (messageHighlights.length > 0) {
      setActiveEvidenceHighlights(messageHighlights);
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

  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    function onWheel(e) {
      e.preventDefault();
      const delta = e.deltaY < 0 ? 0.15 : -0.15;
      setZoom((z) => Math.min(4, Math.max(0.4, +(z + delta).toFixed(2))));
    }
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [doc?.id]);

  if (!doc) {
    return (
      <div className="mx-auto max-w-3xl rounded-2xl bg-white p-10 text-center shadow-card">
        <FileSearch className="mx-auto mb-3 h-10 w-10 text-brandBlue" />
        <h2 className="font-heading text-2xl font-bold text-navy">
          No Drawing Selected
        </h2>
        <p className="mt-2 text-sm text-slate-600">
          Upload a PDF, JPG, or PNG drawing or open a saved session from History to
          inspect the drawing and ask questions.
        </p>
        <button
          type="button"
          onClick={onGoToUpload}
          className="mt-5 rounded-xl bg-brandBlue px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-navy"
        >
          Upload a Drawing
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
                setActiveEvidenceHighlights([]);
                setSelectedBoxIds([]);
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1.5 text-navy hover:bg-surface"
              title="Reset View & Clear Highlights"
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
          ref={viewportRef}
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUp}
          onMouseLeave={handleMouseUp}
          className={`relative flex h-[560px] items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-slate-100 select-none ${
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
                This drawing needs pipeline processing first.
              </p>
              <p className="mt-1 text-xs text-slate-600">
                Run conversion, OpenCV preprocessing, YOLO detection, and PaddleOCR.
              </p>
              <button
                type="button"
                onClick={handleReprocess}
                disabled={reprocessing}
                className="mt-4 rounded-xl bg-brandBlue px-4 py-2 text-xs font-semibold text-white hover:bg-navy"
              >
                Run Processing Pipeline
              </button>
            </div>
          ) : doc.status !== "ready" && !pageInfo ? (
            <div className="flex flex-col items-center gap-2 p-6 text-center text-sm text-slate-600">
              {doc.status === "failed" ? (
                <div className="max-w-md rounded-xl border border-red-200 bg-red-50 p-4 text-red-800">
                  <p className="font-semibold">Processing failed</p>
                  <p className="mt-1 text-xs">
                    {doc.error_message || "An unknown error occurred."}
                  </p>
                </div>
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
                className="max-h-[520px] max-w-full rounded shadow-sm"
              />
              {pageInfo?.width && pageInfo?.height && (
                <svg
                  viewBox={`0 0 ${pageInfo.width} ${pageInfo.height}`}
                  className="pointer-events-none absolute inset-0 h-full w-full"
                  preserveAspectRatio="none"
                >
                  {showOcrBoxes &&
                    pageOcrTexts.map((ocr) => {
                      const isHighlighted =
                        selectedBoxIds.includes(ocr.id) ||
                        pageEvidenceHighlights.some((hb) => boxesMatch(hb.bbox, ocr.bbox));
                      const w = Math.max(2, ocr.bbox.x2 - ocr.bbox.x1);
                      const h = Math.max(2, ocr.bbox.y2 - ocr.bbox.y1);
                      return (
                        <rect
                          key={ocr.id}
                          x={ocr.bbox.x1}
                          y={ocr.bbox.y1}
                          width={w}
                          height={h}
                          fill={
                            isHighlighted
                              ? "rgba(242, 163, 58, 0.30)"
                              : "rgba(31, 111, 178, 0.08)"
                          }
                          stroke={isHighlighted ? "#F2A33A" : "#1F6FB2"}
                          strokeWidth={isHighlighted ? 5 : 2}
                        />
                      );
                    })}

                  {showYoloBoxes &&
                    pageAssociations.map((assoc) => {
                      const det = detById.get(assoc.detection_id);
                      const ocr = ocrById.get(assoc.ocr_text_id);
                      if (!det || !ocr) return null;
                      return (
                        <line
                          key={assoc.id}
                          x1={(det.bbox.x1 + det.bbox.x2) / 2}
                          y1={(det.bbox.y1 + det.bbox.y2) / 2}
                          x2={(ocr.bbox.x1 + ocr.bbox.x2) / 2}
                          y2={(ocr.bbox.y1 + ocr.bbox.y2) / 2}
                          stroke="#0F2A43"
                          strokeWidth={2}
                          strokeDasharray="6 4"
                          opacity={0.65}
                        />
                      );
                    })}

                  {showYoloBoxes &&
                    pageDetections.map((det) => {
                      const isHighlighted =
                        selectedBoxIds.includes(det.id) ||
                        pageEvidenceHighlights.some((hb) => boxesMatch(hb.bbox, det.bbox));
                      const w = Math.max(4, det.bbox.x2 - det.bbox.x1);
                      const h = Math.max(4, det.bbox.y2 - det.bbox.y1);
                      return (
                        <g key={det.id}>
                          <rect
                            x={det.bbox.x1}
                            y={det.bbox.y1}
                            width={w}
                            height={h}
                            fill={
                              isHighlighted
                                ? "rgba(242, 163, 58, 0.30)"
                                : "rgba(242, 163, 58, 0.14)"
                            }
                            stroke="#F2A33A"
                            strokeWidth={isHighlighted ? 6 : 3}
                          />
                          <text
                            x={det.bbox.x1}
                            y={Math.max(16, det.bbox.y1 - 6)}
                            fill="#0F2A43"
                            fontSize="16"
                            fontWeight="700"
                          >
                            {det.label} ({(det.confidence * 100).toFixed(0)}%)
                          </text>
                        </g>
                      );
                    })}

                  {/* Active evidence highlight rings (visible even if overlay toggles are off) */}
                  {pageEvidenceHighlights.map((hb, idx) => {
                    const w = Math.max(6, hb.bbox.x2 - hb.bbox.x1);
                    const h = Math.max(6, hb.bbox.y2 - hb.bbox.y1);
                    return (
                      <g key={`ev-hl-${idx}`}>
                        <rect
                          x={hb.bbox.x1 - 4}
                          y={hb.bbox.y1 - 4}
                          width={w + 8}
                          height={h + 8}
                          fill="rgba(242, 163, 58, 0.22)"
                          stroke="#F2A33A"
                          strokeWidth={5}
                          rx={4}
                        />
                      </g>
                    );
                  })}
                </svg>
              )}
            </div>
          ) : null}
        </div>
      </div>

      {/* Right: Chat Q&A + Extractions Tabs */}
      <div className="flex h-[672px] flex-col rounded-2xl bg-white p-5 shadow-card lg:col-span-5">
        <div className="mb-4 flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div className="flex rounded-xl bg-surface p-1 text-xs font-semibold">
            <button
              type="button"
              onClick={() => setRightTab("chat")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
                rightTab === "chat"
                  ? "bg-navy text-white shadow-sm"
                  : "text-slate-600 hover:text-navy"
              }`}
            >
              <MessageSquareText className="h-3.5 w-3.5" />
              <span>Chat Q&amp;A ({messages.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setRightTab("extractions")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
                rightTab === "extractions"
                  ? "bg-navy text-white shadow-sm"
                  : "text-slate-600 hover:text-navy"
              }`}
            >
              <Cpu className="h-3.5 w-3.5" />
              <span>
                Detections &amp; OCR ({pageDetections.length + pageOcrTexts.length})
              </span>
            </button>
          </div>
        </div>

        {rightTab === "chat" ? (
          <div className="flex min-h-0 flex-1 flex-col">
            {/* Messages list */}
            <div className="flex-1 space-y-3 overflow-y-auto pr-1">
              {loadingMessages ? (
                <div className="flex items-center justify-center py-10 text-sm text-slate-500">
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  <span>Loading conversation...</span>
                </div>
              ) : messages.length === 0 ? (
                <div className="rounded-xl bg-surface/70 p-5 text-center">
                  <Sparkles className="mx-auto mb-2 h-6 w-6 text-accent" />
                  <p className="font-heading text-base font-bold text-navy">
                    Ask About This Drawing
                  </p>
                  <p className="mt-1 text-xs text-slate-600">
                    Answers use only visual and extracted evidence from the drawing. Click
                    any cited evidence pill to highlight it on the viewer.
                  </p>
                  <div className="mt-4 flex flex-wrap justify-center gap-2">
                    {SUGGESTED_QUESTIONS.map((q) => (
                      <button
                        key={q}
                        type="button"
                        disabled={doc.status !== "ready" || sendingQuestion}
                        onClick={() => handleAskQuestion(q)}
                        className="rounded-full border border-brandBlue/25 bg-white px-3 py-1.5 text-xs font-semibold text-brandBlue transition hover:border-brandBlue hover:bg-brandBlue/5 disabled:opacity-50"
                      >
                        {q}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                messages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`rounded-2xl p-3.5 text-sm ${
                      msg.role === "user"
                        ? "ml-8 bg-navy text-white"
                        : "mr-4 border border-slate-200 bg-surface/60 text-navy"
                    }`}
                  >
                    {msg.role === "assistant" && msg.is_uncertain && (
                      <div className="mb-2 flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-900">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                        <span>
                          Uncertain answer — drawing evidence may be unclear or missing.
                        </span>
                      </div>
                    )}

                    <p className="whitespace-pre-wrap leading-relaxed">{msg.content}</p>

                    {msg.role === "assistant" &&
                      Array.isArray(msg.evidence) &&
                      msg.evidence.length > 0 && (
                        <div className="mt-3 border-t border-slate-200/80 pt-2.5">
                          <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                            Evidence (click to highlight)
                          </p>
                          <div className="flex flex-wrap gap-1.5">
                            {msg.evidence.map((ev, idx) => (
                              <button
                                key={`${msg.id}-ev-${idx}`}
                                type="button"
                                onClick={() =>
                                  handleEvidenceClick(ev, msg.highlight_boxes || [])
                                }
                                className="inline-flex items-center gap-1 rounded-full border border-brandBlue/30 bg-white px-2.5 py-1 text-xs font-semibold text-brandBlue transition hover:border-accent hover:bg-amber-50 hover:text-navy"
                              >
                                <MapPin className="h-3 w-3 shrink-0 text-accent" />
                                <span>{ev.label}</span>
                                {typeof ev.confidence === "number" && (
                                  <span className="text-[10px] text-slate-400">
                                    {(ev.confidence * 100).toFixed(0)}%
                                  </span>
                                )}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                  </div>
                ))
              )}

              {sendingQuestion && (
                <div className="mr-4 flex items-center gap-2 rounded-2xl border border-slate-200 bg-surface/60 p-3.5 text-xs font-semibold text-navy">
                  <Loader2 className="h-4 w-4 animate-spin text-brandBlue" />
                  <span>Retrieving evidence and analyzing drawing...</span>
                </div>
              )}
              <div ref={chatEndRef} />
            </div>

            {/* Quick suggestions strip when chat already has messages */}
            {messages.length > 0 && (
              <div className="mt-2 flex gap-1.5 overflow-x-auto pb-1">
                {SUGGESTED_QUESTIONS.slice(0, 2).map((q) => (
                  <button
                    key={q}
                    type="button"
                    disabled={doc.status !== "ready" || sendingQuestion}
                    onClick={() => handleAskQuestion(q)}
                    className="shrink-0 rounded-full border border-slate-200 bg-surface px-2.5 py-1 text-[11px] font-semibold text-slate-600 hover:border-brandBlue hover:text-brandBlue disabled:opacity-50"
                  >
                    {q}
                  </button>
                ))}
              </div>
            )}

            {/* Chat error alert */}
            {chatError && (
              <div className="mt-2 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                <span className="flex-1">{chatError}</span>
              </div>
            )}

            {/* Input form */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleAskQuestion();
              }}
              className="mt-3 flex items-center gap-2 border-t border-slate-100 pt-3"
            >
              <input
                type="text"
                value={questionInput}
                onChange={(e) => setQuestionInput(e.target.value)}
                disabled={doc.status !== "ready" || sendingQuestion}
                placeholder={
                  doc.status === "ready"
                    ? "Ask a question (e.g. What is the ID of the pump?)"
                    : "Wait for drawing processing to finish..."
                }
                className="flex-1 rounded-xl border border-slate-200 bg-surface/60 px-3.5 py-2.5 text-sm text-navy outline-none focus:border-brandBlue disabled:opacity-60"
              />
              <button
                type="submit"
                disabled={
                  doc.status !== "ready" || sendingQuestion || !questionInput.trim()
                }
                className="inline-flex items-center gap-1.5 rounded-xl bg-brandBlue px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-navy disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Send className="h-4 w-4" />
                <span>Ask</span>
              </button>
            </form>
          </div>
        ) : (
          /* Detections & OCR Inspector Tab */
          <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto pr-1">
            <div>
              <div className="mb-2 flex items-center justify-between">
                <h3 className="font-heading text-sm font-bold text-navy">
                  Detected Components ({pageDetections.length})
                </h3>
                <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-navy">
                  YOLO + Links
                </span>
              </div>

              <div className="space-y-2">
                {pageDetections.length === 0 ? (
                  <p className="rounded-xl bg-surface p-3 text-center text-xs text-slate-500">
                    No components detected on this page by the active YOLO weights.
                  </p>
                ) : (
                  pageDetections.map((det) => {
                    const assoc = associationByDetection.get(det.id);
                    const linkedOcr = assoc ? ocrById.get(assoc.ocr_text_id) : null;
                    const isSelected = selectedBoxIds.includes(det.id);
                    return (
                      <button
                        key={det.id}
                        type="button"
                        onClick={() => {
                          setActiveEvidenceHighlights([]);
                          const ids = linkedOcr ? [det.id, linkedOcr.id] : [det.id];
                          setSelectedBoxIds((prev) =>
                            prev.includes(det.id) ? [] : ids
                          );
                        }}
                        className={`flex w-full items-center justify-between rounded-xl border px-3 py-2 text-left text-sm transition ${
                          isSelected
                            ? "border-accent bg-amber-50"
                            : "border-slate-100 bg-surface/50 hover:border-accent/60"
                        }`}
                      >
                        <div>
                          <span className="font-semibold capitalize text-navy">
                            {det.label}
                          </span>
                          {linkedOcr ? (
                            <p className="mt-0.5 text-xs text-brandBlue">
                              Label:{" "}
                              <span className="font-mono font-semibold">
                                {linkedOcr.text}
                              </span>{" "}
                              (dist {assoc.distance}px, link{" "}
                              {(assoc.confidence * 100).toFixed(0)}%)
                            </p>
                          ) : (
                            <p className="mt-0.5 text-xs text-slate-400">
                              No nearby OCR label linked
                            </p>
                          )}
                        </div>
                        <span className="ml-2 shrink-0 rounded-full bg-white px-2 py-0.5 text-xs font-semibold text-navy shadow-sm">
                          {(det.confidence * 100).toFixed(0)}%
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            </div>

            <div>
              <div className="mb-2 flex items-center justify-between">
                <h3 className="font-heading text-sm font-bold text-navy">
                  Extracted Text &amp; Dimensions ({pageOcrTexts.length})
                </h3>
                <span className="rounded-full bg-surface px-2 py-0.5 text-[11px] font-semibold text-brandBlue">
                  PaddleOCR
                </span>
              </div>

              <input
                type="text"
                value={ocrSearch}
                onChange={(e) => setOcrSearch(e.target.value)}
                placeholder="Filter text (e.g. P-101, Ø150, mm)..."
                className="mb-2 w-full rounded-xl border border-slate-200 bg-surface/60 px-3 py-2 text-xs text-navy outline-none focus:border-brandBlue"
              />

              <div className="space-y-1.5">
                {filteredOcrTexts.length === 0 ? (
                  <p className="rounded-xl bg-surface p-3 text-center text-xs text-slate-500">
                    No matching OCR text found on this page.
                  </p>
                ) : (
                  filteredOcrTexts.map((ocr) => {
                    const isSelected = selectedBoxIds.includes(ocr.id);
                    return (
                      <button
                        key={ocr.id}
                        type="button"
                        onClick={() => {
                          setActiveEvidenceHighlights([]);
                          setSelectedBoxIds((prev) =>
                            prev.includes(ocr.id) ? [] : [ocr.id]
                          );
                        }}
                        className={`flex w-full items-center justify-between rounded-xl border px-3 py-2 text-left text-xs transition ${
                          isSelected
                            ? "border-accent bg-amber-50"
                            : "border-slate-100 bg-surface/50 hover:border-brandBlue/40"
                        }`}
                      >
                        <span className="font-mono font-semibold text-navy">
                          {ocr.text}
                        </span>
                        <span className="ml-2 shrink-0 rounded-full bg-white px-2 py-0.5 font-semibold text-slate-600 shadow-sm">
                          {(ocr.confidence * 100).toFixed(0)}%
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
