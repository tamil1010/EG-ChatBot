import { useEffect, useState } from "react";
import { FileText, Image as ImageIcon, RefreshCw, AlertCircle } from "lucide-react";
import { listDocuments } from "../api/client";

export default function HistoryScreen({ onSelectDocument, refreshSignal }) {
  const [documents, setDocuments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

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

  return (
    <div className="mx-auto max-w-5xl rounded-2xl bg-white p-6 shadow-card sm:p-8">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-heading text-2xl font-bold text-navy">
            Drawing &amp; Chat History
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Reopen any previously uploaded engineering drawing from Supabase.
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

      {error && (
        <div className="mb-4 flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
          <p>{error}</p>
        </div>
      )}

      {!loading && !error && documents.length === 0 && (
        <div className="rounded-xl bg-surface p-8 text-center text-sm text-slate-600">
          No drawings uploaded yet. Upload your first PDF, JPG, or PNG drawing to get
          started.
        </div>
      )}

      <div className="divide-y divide-slate-100">
        {documents.map((doc) => (
          <div
            key={doc.id}
            className="flex flex-col justify-between gap-4 py-4 sm:flex-row sm:items-center"
          >
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-navy/10 text-navy">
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
                  {(doc.file_size_bytes / 1024).toFixed(1)} KB • Uploaded{" "}
                  {new Date(doc.created_at).toLocaleString()}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-3">
              <span className="rounded-full bg-surface px-3 py-1 text-xs font-semibold uppercase text-navy">
                {doc.status}
              </span>
              <button
                type="button"
                onClick={() => onSelectDocument?.(doc)}
                className="rounded-xl bg-brandBlue px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-navy"
              >
                Open
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

