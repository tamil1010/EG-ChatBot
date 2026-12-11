import { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  FileText,
  Image as ImageIcon,
  MessageSquareText,
  RefreshCw,
  Search,
} from "lucide-react";
import { listDocuments } from "../api/client";

function statusBadgeStyle(status) {
  if (status === "ready") return "bg-emerald-100 text-emerald-800";
  if (status === "failed") return "bg-red-100 text-red-700";
  if (status === "uploaded") return "bg-blue-100 text-brandBlue";
  return "bg-amber-100 text-amber-800";
}

export default function HistoryScreen({ onSelectDocument, refreshSignal }) {
  const [documents, setDocuments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [searchQuery, setSearchQuery] = useState("");

  async function fetchDocs() {
    setLoading(true);
    setError("");
    try {
      const data = await listDocuments();
      setDocuments(data.documents || []);
    } catch (err) {
      setError(err.message || "Could not load document history.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    fetchDocs();
  }, [refreshSignal]);

  const filteredDocuments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return documents;
    return documents.filter(
      (doc) =>
        doc.original_filename.toLowerCase().includes(q) ||
        doc.file_type.toLowerCase().includes(q) ||
        doc.status.toLowerCase().includes(q)
    );
  }, [documents, searchQuery]);

  return (
    <div className="mx-auto max-w-5xl rounded-2xl bg-white p-6 shadow-card sm:p-8">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-heading text-2xl font-bold text-navy">
            Drawing &amp; Chat History
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Reopen any uploaded engineering drawing and its saved Q&amp;A conversation.
          </p>
        </div>
        <button
          type="button"
          onClick={fetchDocs}
          className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-surface px-4 py-2 text-sm font-semibold text-navy transition hover:bg-slate-200/70"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          <span>Refresh</span>
        </button>
      </div>

      <div className="relative mb-5">
        <Search className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search drawings by filename, format, or status..."
          className="w-full rounded-xl border border-slate-200 bg-surface/60 py-2.5 pl-10 pr-4 text-sm text-navy outline-none focus:border-brandBlue"
        />
      </div>

      {error && (
        <div className="mb-4 flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
          <div className="flex-1">
            <p className="font-semibold">Unable to load history</p>
            <p className="mt-0.5">{error}</p>
          </div>
          <button
            type="button"
            onClick={fetchDocs}
            className="rounded-lg bg-white px-3 py-1 text-xs font-semibold text-red-700 shadow-sm hover:bg-red-100"
          >
            Retry
          </button>
        </div>
      )}

      {!loading && !error && filteredDocuments.length === 0 && (
        <div className="rounded-xl bg-surface p-8 text-center text-sm text-slate-600">
          {documents.length === 0
            ? "No drawings uploaded yet. Upload your first PDF, JPG, or PNG drawing to get started."
            : "No drawings match your search filter."}
        </div>
      )}

      <div className="divide-y divide-slate-100">
        {filteredDocuments.map((doc) => (
          <div
            key={doc.id}
            className="flex flex-col justify-between gap-4 py-4 sm:flex-row sm:items-center"
          >
            <div className="flex items-start gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-navy/10 text-navy">
                {doc.file_type === "pdf" ? (
                  <FileText className="h-5 w-5" />
                ) : (
                  <ImageIcon className="h-5 w-5" />
                )}
              </div>
              <div>
                <p className="font-semibold text-navy">{doc.original_filename}</p>
                <p className="text-xs text-slate-500">
                  {doc.file_type.toUpperCase()} •{" "}
                  {(doc.file_size_bytes / 1024).toFixed(1)} KB •{" "}
                  {doc.page_count > 0 ? `${doc.page_count} page(s) • ` : ""}
                  {new Date(doc.created_at).toLocaleString()}
                </p>
                {doc.status_message && (
                  <p className="mt-1 max-w-xl truncate text-xs text-slate-500">
                    {doc.status_message}
                  </p>
                )}
              </div>
            </div>

            <div className="flex items-center gap-3">
              <span
                className={`rounded-full px-3 py-1 text-xs font-semibold uppercase ${statusBadgeStyle(
                  doc.status
                )}`}
              >
                {doc.status}
              </span>
              <button
                type="button"
                onClick={() => onSelectDocument?.(doc)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-brandBlue px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-navy"
              >
                <MessageSquareText className="h-3.5 w-3.5" />
                <span>Open Chat</span>
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
