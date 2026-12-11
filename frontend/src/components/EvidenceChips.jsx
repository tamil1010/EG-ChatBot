import { MapPin } from "lucide-react";

export default function EvidenceChips({ evidence, onSelectEvidence }) {
  if (!Array.isArray(evidence) || evidence.length === 0) {
    return null;
  }

  return (
    <div className="flex flex-wrap gap-1.5">
      {evidence.map((ev, index) => {
        const hasConfidence = typeof ev.confidence === "number";
        const kindLabel = ev.kind || "visual";
        const cleanLabel = String(ev.label || "").replace(/^(DET|OCR|ASSOC)-\d+:\s*/i, "");
        return (
          <button
            key={`${kindLabel}-${ev.id || index}`}
            type="button"
            onClick={() => onSelectEvidence?.(ev)}
            className="inline-flex items-center gap-1 rounded-full border border-brandBlue/30 bg-surface/70 px-2.5 py-1 text-[11px] font-semibold text-navy transition hover:border-accent hover:bg-amber-50"
          >
            <MapPin className="h-3 w-3 shrink-0 text-accent" />
            <span className="uppercase text-[10px] text-brandBlue">{kindLabel}</span>
            <span>{cleanLabel}</span>
            {hasConfidence && (
              <span className="text-[10px] text-slate-500">
                {Math.round(ev.confidence * 100)}%
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
