import { useRef, useState } from "react";
import { CloudUpload, Loader2 } from "lucide-react";
import { uploadDocument } from "../api/client";
import ErrorAlert from "./ErrorAlert";

const ALLOWED_EXTENSIONS = [".pdf", ".jpg", ".jpeg", ".png"];
const ALLOWED_MIME_TYPES = ["application/pdf", "image/jpeg", "image/png"];
const MAX_MB = 25;
const MAX_BYTES = MAX_MB * 1024 * 1024;

function validateFile(file) {
  if (!file) return "Please select a drawing file.";
  const lower = file.name.toLowerCase();
  const validExt = ALLOWED_EXTENSIONS.some((ext) => lower.endsWith(ext));
  const validMime = !file.type || ALLOWED_MIME_TYPES.includes(file.type);
  if (!validExt || !validMime) {
    return "Unsupported file type. Please choose a PDF, JPG, or PNG file.";
  }
  if (file.size === 0) {
    return "This file is empty (0 bytes). Please choose a valid drawing.";
  }
  if (file.size > MAX_BYTES) {
    const sizeMb = (file.size / (1024 * 1024)).toFixed(1);
    return `File is too large (${sizeMb} MB). Maximum allowed size is ${MAX_MB} MB.`;
  }
  return "";
}

export default function UploadCard({ onUploaded, fileInputRef: externalRef }) {
  const internalRef = useRef(null);
  const fileInputRef = externalRef || internalRef;

  const [isDragging, setIsDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [selectedName, setSelectedName] = useState("");
  const [error, setError] = useState("");

  async function processFile(file) {
    if (!file || uploading) return;
    const validationErr = validateFile(file);
    if (validationErr) {
      setError(validationErr);
      return;
    }

    setError("");
    setSelectedName(file.name);
    setUploading(true);

    try {
      const created = await uploadDocument(file);
      onUploaded?.(created);
    } catch (err) {
      // Surface the backend's detail message directly
      setError(err?.detail || err?.message || "Upload failed.");
    } finally {
      setUploading(false);
      setSelectedName("");
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  }

  function handleDrop(event) {
    event.preventDefault();
    setIsDragging(false);
    const file = event.dataTransfer?.files?.[0];
    if (file) {
      processFile(file);
    }
  }

  return (
    <section
      aria-label="New drawing upload"
      className="rounded-2xl bg-white p-4 shadow-card"
    >
      <h2 className="font-heading text-base font-bold text-navy">New drawing</h2>
      <p className="mt-0.5 text-xs text-slate-500">PDF, JPG, or PNG up to {MAX_MB} MB</p>

      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={handleDrop}
        className={`mt-3 flex flex-col items-center justify-center rounded-xl border-2 border-dashed px-3 py-5 text-center transition ${
          isDragging
            ? "border-accent bg-amber-50/70"
            : "border-slate-300 bg-surface/60 hover:border-brandBlue"
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept=".pdf,.jpg,.jpeg,.png"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) processFile(file);
          }}
        />

        {uploading ? (
          <div className="flex flex-col items-center gap-2 py-1">
            <Loader2 className="h-6 w-6 animate-spin text-brandBlue" />
            <p className="max-w-[200px] truncate text-xs font-semibold text-navy">
              Uploading {selectedName}...
            </p>
            <div className="h-1.5 w-36 overflow-hidden rounded-full bg-slate-200">
              <div className="h-full w-2/3 animate-pulse rounded-full bg-brandBlue" />
            </div>
          </div>
        ) : (
          <>
            <div className="mb-2 flex h-9 w-9 items-center justify-center rounded-full bg-brandBlue/10 text-brandBlue">
              <CloudUpload className="h-5 w-5" />
            </div>
            <p className="text-xs font-semibold text-navy">Drag &amp; drop drawing here</p>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="mt-2.5 rounded-lg bg-brandBlue px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-navy"
            >
              Browse files
            </button>
          </>
        )}
      </div>

      {error && (
        <div className="mt-3">
          <ErrorAlert
            title="Upload error"
            message={error}
            onDismiss={() => setError("")}
          />
        </div>
      )}
    </section>
  );
}
