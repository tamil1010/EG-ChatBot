import { AlertCircle, Check, Loader2 } from "lucide-react";

const STAGES = [
  { key: "uploaded", label: "Uploaded" },
  { key: "converting", label: "Converting" },
  { key: "preprocessing", label: "Preprocessing" },
  { key: "detecting", label: "Detecting" },
  { key: "reading_text", label: "Reading text" },
  { key: "associating", label: "Associating" },
  { key: "ready", label: "Ready" },
];

function resolveStageIndex(status) {
  if (!status || status === "uploading") return 0;
  const idx = STAGES.findIndex((s) => s.key === status);
  return idx;
}

export default function StatusStepper({ document, onTryAnotherFile }) {
  if (!document) return null;

  const { status, status_message: statusMessage, error_message: errorMessage } = document;
  const isFailed = status === "failed";
  const isReady = status === "ready";
  const currentIdx = resolveStageIndex(status);

  if (isFailed) {
    return (
      <div
        role="alert"
        aria-live="polite"
        className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900 shadow-card"
      >
        <div className="flex items-start gap-2.5">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
          <div>
            <p className="font-semibold">Processing failed</p>
            <p className="mt-0.5 text-xs text-red-800">
              {errorMessage || statusMessage || "Unable to process this drawing."}
            </p>
          </div>
        </div>
        {onTryAnotherFile && (
          <button
            type="button"
            onClick={onTryAnotherFile}
            className="rounded-xl bg-white px-3 py-1.5 text-xs font-semibold text-red-700 shadow-sm transition hover:bg-red-100"
          >
            Try another file
          </button>
        )}
      </div>
    );
  }

  return (
    <div
      aria-live="polite"
      className="w-full min-w-0 shrink-0 rounded-2xl bg-white px-4 py-3 shadow-card"
    >
      <div className="flex w-full min-w-0 items-center justify-between gap-1 overflow-x-auto pb-1">
        {STAGES.map((stage, idx) => {
          const isCompleted = isReady || (currentIdx !== -1 && idx < currentIdx);
          const isCurrent = !isReady && idx === currentIdx;
          const isLast = idx === STAGES.length - 1;

          return (
            <div
              key={stage.key}
              className={`flex items-center ${isLast ? "shrink-0" : "min-w-0 flex-1"}`}
            >
              <div className="flex flex-col items-center gap-1 text-center">
                <div
                  className={`flex h-6 w-6 items-center justify-center rounded-full border text-xs font-bold transition ${
                    isCompleted
                      ? "border-emerald-500 bg-emerald-500 text-white"
                      : isCurrent
                      ? "border-brandBlue bg-brandBlue text-white"
                      : "border-slate-300 bg-surface text-slate-400"
                  }`}
                >
                  {isCompleted ? (
                    <Check className="h-3.5 w-3.5" />
                  ) : isCurrent ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <span>{idx + 1}</span>
                  )}
                </div>
                <span
                  className={`whitespace-nowrap text-[10px] font-semibold sm:text-[11px] ${
                    isCurrent
                      ? "text-brandBlue"
                      : isCompleted
                      ? "text-navy"
                      : "text-slate-400"
                  }`}
                >
                  {stage.label}
                </span>
              </div>

              {!isLast && (
                <div
                  className={`mx-1 mb-4 h-0.5 min-w-[12px] flex-1 rounded ${
                    isCompleted ? "bg-emerald-400" : "bg-slate-200"
                  }`}
                />
              )}
            </div>
          );
        })}
      </div>

      {statusMessage && (
        <p
          title={statusMessage}
          className="mt-1.5 truncate border-t border-slate-100 pt-1.5 text-xs text-slate-600"
        >
          {statusMessage}
        </p>
      )}
    </div>
  );
}
