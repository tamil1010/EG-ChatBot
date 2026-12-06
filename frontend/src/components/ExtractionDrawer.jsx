import { useState } from "react";
import { ChevronDown, ChevronUp, Cpu, FileText, Loader2 } from "lucide-react";
import EmptyState from "./EmptyState";
import ErrorAlert from "./ErrorAlert";

export default function ExtractionDrawer({
  extraction,
  loading,
  error,
  onRetry,
  onSelectHighlight,
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [activeTab, setActiveTab] = useState("components");

  const detections = extraction?.detections || [];
  const ocrTexts = extraction?.ocr_texts || [];
  const totalCount = detections.length + ocrTexts.length;

  function handleSelectRow(kind, item) {
    if (!item?.bbox) return;
    onSelectHighlight?.({
      page_number: item.page_number || 1,
      kind,
      label: kind === "detection" ? item.label : item.text,
      bbox: item.bbox,
    });
  }

  return (
    <section
      aria-label="What the system found"
      className="rounded-2xl bg-white shadow-card"
    >
      <button
        type="button"
        onClick={() => setIsOpen((open) => !open)}
        aria-expanded={isOpen}
        className="flex w-full items-center justify-between px-4 py-3 text-left"
      >
        <div className="flex items-center gap-2">
          <span className="font-heading text-sm font-bold text-navy">
            What the system found
          </span>
          <span className="rounded-full bg-surface px-2.5 py-0.5 text-xs font-semibold text-brandBlue">
            {detections.length} components · {ocrTexts.length} text
          </span>
        </div>
        {isOpen ? (
          <ChevronUp className="h-4 w-4 text-slate-500" />
        ) : (
          <ChevronDown className="h-4 w-4 text-slate-500" />
        )}
      </button>

      {isOpen && (
        <div className="border-t border-slate-100 px-4 pb-4 pt-3">
          {error && (
            <div className="mb-3">
              <ErrorAlert
                title="Could not load extracted items"
                message={error}
                onRetry={onRetry}
              />
            </div>
          )}

          <div className="mb-3 flex items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveTab("components")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                activeTab === "components"
                  ? "bg-navy text-white"
                  : "bg-surface text-slate-600 hover:text-navy"
              }`}
            >
              <Cpu className="h-3.5 w-3.5" />
              <span>Components ({detections.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("text")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                activeTab === "text"
                  ? "bg-navy text-white"
                  : "bg-surface text-slate-600 hover:text-navy"
              }`}
            >
              <FileText className="h-3.5 w-3.5" />
              <span>Text ({ocrTexts.length})</span>
            </button>
          </div>

          {loading ? (
            <div className="flex items-center justify-center py-6 text-xs text-slate-500">
              <Loader2 className="mr-2 h-4 w-4 animate-spin text-brandBlue" />
              <span>Loading extracted data...</span>
            </div>
          ) : totalCount === 0 ? (
            <EmptyState
              variant="compact"
              title="Nothing extracted yet"
              description="Detected components and OCR labels will appear here once analysis completes."
            />
          ) : activeTab === "components" ? (
            detections.length === 0 ? (
              <EmptyState
                variant="compact"
                title="No components detected"
                description="YOLO did not detect components on this drawing."
              />
            ) : (
              <div className="max-h-44 space-y-1.5 overflow-y-auto pr-1">
                {detections.map((det) => (
                  <button
                    key={det.id}
                    type="button"
                    onClick={() => handleSelectRow("detection", det)}
                    className="flex w-full items-center justify-between rounded-xl border border-slate-100 bg-surface/50 px-3 py-2 text-left text-xs transition hover:border-accent hover:bg-amber-50/60"
                  >
                    <span className="font-semibold capitalize text-navy">
                      {det.label}
                      <span className="ml-2 font-normal text-slate-500">
                        p.{det.page_number}
                      </span>
                    </span>
                    <span className="rounded-full bg-white px-2 py-0.5 font-semibold text-navy shadow-sm">
                      {Math.round((det.confidence || 0) * 100)}%
                    </span>
                  </button>
                ))}
              </div>
            )
          ) : ocrTexts.length === 0 ? (
            <EmptyState
              variant="compact"
              title="No text extracted"
              description="PaddleOCR did not find readable text on this drawing."
            />
          ) : (
            <div className="max-h-44 space-y-1.5 overflow-y-auto pr-1">
              {ocrTexts.map((ocr) => (
                <button
                  key={ocr.id}
                  type="button"
                  onClick={() => handleSelectRow("ocr", ocr)}
                  className="flex w-full items-center justify-between rounded-xl border border-slate-100 bg-surface/50 px-3 py-2 text-left text-xs transition hover:border-brandBlue hover:bg-brandBlue/5"
                >
                  <span className="truncate font-mono font-semibold text-navy">
                    {ocr.text}
                    <span className="ml-2 font-sans font-normal text-slate-500">
                      p.{ocr.page_number}
                    </span>
                  </span>
                  <span className="ml-2 shrink-0 rounded-full bg-white px-2 py-0.5 font-semibold text-brandBlue shadow-sm">
                    {Math.round((ocr.confidence || 0) * 100)}%
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
