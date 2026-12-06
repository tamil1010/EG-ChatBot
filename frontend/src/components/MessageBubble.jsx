import { AlertTriangle, Eye } from "lucide-react";
import EvidenceChips from "./EvidenceChips";

export default function MessageBubble({
  message,
  onSelectEvidence,
  onShowAllHighlights,
}) {
  const isUser = message.role === "user";

  if (isUser) {
    return (
      <div className="flex justify-end">
        <div className="max-w-[85%] rounded-2xl rounded-br-sm bg-brandBlue px-4 py-2.5 text-sm text-white shadow-sm">
          <p className="whitespace-pre-wrap break-words leading-relaxed">
            {message.content}
          </p>
        </div>
      </div>
    );
  }

  const evidence = Array.isArray(message.evidence) ? message.evidence : [];
  const highlightBoxes = Array.isArray(message.highlight_boxes)
    ? message.highlight_boxes
    : [];

  return (
    <div className="flex items-start gap-2">
      <span
        aria-hidden="true"
        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white text-sm shadow-card"
      >
        🤖
      </span>
      <article className="min-w-0 flex-1 rounded-2xl rounded-bl-sm bg-white p-3.5 text-sm text-navy shadow-card">
        {message.is_uncertain && (
          <div className="mb-2.5 rounded-xl border border-accent/60 bg-amber-50 px-3 py-2 text-xs text-navy">
            <div className="flex items-center gap-1.5 font-bold">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-accent" />
              <span className="rounded bg-accent px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-navy">
                Uncertain
              </span>
            </div>
            <p className="mt-1 text-slate-700">
              The drawing doesn&apos;t clearly support this answer.
            </p>
          </div>
        )}

        <p className="whitespace-pre-wrap break-words leading-relaxed">
          {message.content}
        </p>

        {(evidence.length > 0 || highlightBoxes.length > 0) && (
          <div className="mt-3 border-t border-slate-100 pt-2.5">
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Evidence
              </span>
              {highlightBoxes.length > 0 && (
                <button
                  type="button"
                  onClick={() => onShowAllHighlights?.(highlightBoxes)}
                  className="inline-flex items-center gap-1 rounded-lg bg-surface px-2 py-1 text-[11px] font-semibold text-brandBlue transition hover:bg-brandBlue/10"
                >
                  <Eye className="h-3 w-3" />
                  <span>Show on drawing</span>
                </button>
              )}
            </div>

            <EvidenceChips
              evidence={evidence}
              onSelectEvidence={(ev) => onSelectEvidence?.(ev, highlightBoxes)}
            />
          </div>
        )}
      </article>
    </div>
  );
}
