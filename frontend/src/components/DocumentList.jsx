import { FileText, Image as ImageIcon, Loader2 } from "lucide-react";
import EmptyState from "./EmptyState";
import ErrorAlert from "./ErrorAlert";

function formatRelativeTime(isoString) {
  if (!isoString) return "";
  const ts = new Date(isoString).getTime();
  if (Number.isNaN(ts)) return "";
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return "just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return `${diffDay}d ago`;
  return new Date(isoString).toLocaleDateString();
}

function getStatusBadgeClass(status) {
  if (status === "ready") return "bg-emerald-100 text-emerald-800";
  if (status === "failed") return "bg-red-100 text-red-700";
  return "bg-brandBlue/10 text-brandBlue";
}

export default function DocumentList({
  documents,
  selectedDocumentId,
  loading,
  error,
  onSelect,
  onRetry,
}) {
  return (
    <section
      aria-label="Uploaded drawings"
      className="flex min-h-0 flex-1 flex-col rounded-2xl bg-white p-4 shadow-card"
    >
      <div className="mb-3 flex items-center justify-between">
        <h2 className="font-heading text-base font-bold text-navy">Drawings</h2>
        <span className="rounded-full bg-surface px-2 py-0.5 text-xs font-semibold text-slate-600">
          {documents.length}
        </span>
      </div>

      {error && (
        <div className="mb-3">
          <ErrorAlert title="Could not load list" message={error} onRetry={onRetry} />
        </div>
      )}

      {loading ? (
        <div className="flex flex-1 items-center justify-center py-8 text-xs text-slate-500">
          <Loader2 className="mr-2 h-4 w-4 animate-spin text-brandBlue" />
          <span>Loading drawings...</span>
        </div>
      ) : documents.length === 0 ? (
        <EmptyState
          variant="compact"
          title="No drawings yet"
          description="Uploaded PDF, JPG, or PNG files will appear here."
        />
      ) : (
        <ul className="min-h-0 flex-1 space-y-2 overflow-y-auto pr-1">
          {documents.map((doc) => {
            const isSelected = doc.id === selectedDocumentId;
            const isPdf = doc.file_type?.toLowerCase() === "pdf";
            return (
              <li key={doc.id}>
                <button
                  type="button"
                  onClick={() => onSelect?.(doc)}
                  aria-current={isSelected ? "true" : undefined}
                  className={`flex w-full items-start gap-2.5 rounded-xl border p-2.5 text-left transition ${
                    isSelected
                      ? "border-brandBlue bg-brandBlue/5 shadow-sm"
                      : "border-slate-100 bg-surface/40 hover:border-slate-300 hover:bg-surface"
                  }`}
                >
                  <div
                    className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                      isSelected ? "bg-brandBlue text-white" : "bg-navy/10 text-navy"
                    }`}
                  >
                    {isPdf ? (
                      <FileText className="h-4 w-4" />
                    ) : (
                      <ImageIcon className="h-4 w-4" />
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <p
                      title={doc.original_filename}
                      className="truncate text-xs font-semibold text-navy"
                    >
                      {doc.original_filename}
                    </p>
                    <div className="mt-1 flex items-center justify-between gap-2">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${getStatusBadgeClass(
                          doc.status
                        )}`}
                      >
                        {doc.status.replace("_", " ")}
                      </span>
                      <span className="shrink-0 text-[11px] text-slate-500">
                        {formatRelativeTime(doc.created_at)}
                      </span>
                    </div>
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
