import { ChevronLeft, ChevronRight } from "lucide-react";

export default function PageControls({ currentPage, pageCount, onPageChange }) {
  if (!pageCount || pageCount <= 1) return null;

  return (
    <div className="flex items-center gap-1.5">
      <button
        type="button"
        onClick={() => onPageChange(Math.max(1, currentPage - 1))}
        disabled={currentPage <= 1}
        aria-label="Previous page"
        className="rounded-lg border border-slate-200 bg-white p-1.5 text-navy transition hover:bg-surface disabled:cursor-not-allowed disabled:opacity-40"
      >
        <ChevronLeft className="h-4 w-4" />
      </button>
      <span className="min-w-[78px] text-center text-xs font-semibold text-navy">
        Page {currentPage} of {pageCount}
      </span>
      <button
        type="button"
        onClick={() => onPageChange(Math.min(pageCount, currentPage + 1))}
        disabled={currentPage >= pageCount}
        aria-label="Next page"
        className="rounded-lg border border-slate-200 bg-white p-1.5 text-navy transition hover:bg-surface disabled:cursor-not-allowed disabled:opacity-40"
      >
        <ChevronRight className="h-4 w-4" />
      </button>
    </div>
  );
}
