import { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  CloudUpload,
  FileText,
  Image as ImageIcon,
  Loader2,
  ArrowRight,
} from "lucide-react";
import { getDocumentStatus, uploadDocument } from "../api/client";

const ALLOWED_EXTENSIONS = [".pdf", ".jpg", ".jpeg", ".png"];
const ALLOWED_MIME_TYPES = ["application/pdf", "image/jpeg", "image/png"];
const MAX_FILE_SIZE_MB = 25;
const MAX_FILE_SIZE_BYTES = MAX_FILE_SIZE_MB * 1024 * 1024;

const PIPELINE_STEPS = [
  { key: "uploading", label: "Uploading" },
  { key: "converting", label: "Converting" },
  { key: "detecting", label: "Detecting" },
  { key: "reading_text", label: "Reading Text" },
  { key: "ready", label: "Ready" },
];

function getStepState(currentStatus, stepKey) {
  if (!currentStatus) return "pending";
  if (currentStatus === "failed") return "failed";

  // In Phase 1, documents settle at "uploaded" after Supabase Storage upload
  if (currentStatus === "uploaded") {
    return stepKey === "uploading" ? "done" : "pending";
  }

  const normalized =
    currentStatus === "preprocessing"
      ? "converting"
      : currentStatus === "associating"
      ? "reading_text"
      : currentStatus;

  const order = PIPELINE_STEPS.map((s) => s.key);
  const currentIdx = order.indexOf(normalized);
  const stepIdx = order.indexOf(stepKey);

  if (currentIdx === -1) return "pending";
  if (normalized === "ready") return "done";
  if (stepIdx < currentIdx) return "done";
  if (stepIdx === currentIdx) return "active";
  return "pending";
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export default function UploadScreen({ onDocumentUploaded, onOpenChat }) {
  const fileInputRef = useRef(null);
  const [isDragging, setIsDragging] = useState(false);
  const [selectedFile, setSelectedFile] = useState(null);
  const [validationError, setValidationError] = useState("");
  const [uploadError, setUploadError] = useState("");
  const [uploadProgress, setUploadProgress] = useState(0);
  const [isUploading, setIsUploading] = useState(false);
  const [activeDocument, setActiveDocument] = useState(null);

  useEffect(() => {
    if (!activeDocument?.id) return;
    const terminalStatuses = new Set(["uploaded", "ready", "failed"]);
    if (terminalStatuses.has(activeDocument.status)) return;

    const timer = setInterval(async () => {
      try {
        const statusData = await getDocumentStatus(activeDocument.id);
        setActiveDocument((prev) => (prev ? { ...prev, ...statusData } : prev));
      } catch {
        // Keep polling gracefully if a transient network glitch occurs
      }
    }, 1500);

    return () => clearInterval(timer);
  }, [activeDocument?.id, activeDocument?.status]);

  function validateFile(file) {
    if (!file) return "Please select a file.";
    const lowerName = file.name.toLowerCase();
    const hasValidExt = ALLOWED_EXTENSIONS.some((ext) => lowerName.endsWith(ext));
    const hasValidMime = !file.type || ALLOWED_MIME_TYPES.includes(file.type);

    if (!hasValidExt || !hasValidMime) {
      return "Invalid file type. Only PDF, JPG, and PNG engineering drawings are supported.";
    }
    if (file.size === 0) {
      return "The selected file is empty.";
    }
    if (file.size > MAX_FILE_SIZE_BYTES) {
      return `File size (${formatBytes(file.size)}) exceeds the ${MAX_FILE_SIZE_MB} MB limit.`;
    }
    return "";
  }

  function handleFileSelected(file) {
    setUploadError("");
    const err = validateFile(file);
    if (err) {
      setValidationError(err);
      setSelectedFile(null);
      return;
    }
    setValidationError("");
    setSelectedFile(file);
  }

  function handleDrop(event) {
    event.preventDefault();
    setIsDragging(false);
    const file = event.dataTransfer?.files?.[0];
    if (file) {
      handleFileSelected(file);
    }
  }

  async function handleUpload() {
    if (!selectedFile || isUploading) return;
    setIsUploading(true);
    setUploadError("");
    setUploadProgress(0);

    try {
      const created = await uploadDocument(selectedFile, (pct) => {
        setUploadProgress(pct);
      });
      setActiveDocument(created);
      onDocumentUploaded?.(created);
    } catch (err) {
      setUploadError(err.message || "Failed to upload drawing.");
    } finally {
      setIsUploading(false);
    }
  }

  const currentStatus = isUploading ? "uploading" : activeDocument?.status;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="rounded-2xl bg-white p-6 shadow-card sm:p-8">
        <div className="mb-6">
          <h2 className="font-heading text-2xl font-bold text-navy">
            Upload Engineering Drawing
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Upload a PDF, JPG, or PNG drawing (up to {MAX_FILE_SIZE_MB} MB). The original
            file is securely stored in Supabase Storage and queued for analysis.
          </p>
        </div>

        {/* Drag-and-drop zone */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          onClick={() => fileInputRef.current?.click()}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              fileInputRef.current?.click();
            }
          }}
          className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-12 text-center transition ${
            isDragging
              ? "border-accent bg-amber-50/60"
              : "border-slate-300 bg-surface/60 hover:border-brandBlue hover:bg-surface"
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) handleFileSelected(file);
            }}
          />
          <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-brandBlue/10 text-brandBlue">
            <CloudUpload className="h-7 w-7" />
          </div>
          <p className="text-base font-semibold text-navy">
            Drag and drop your engineering drawing here
          </p>
          <p className="mt-1 text-sm text-slate-500">
            or <span className="font-semibold text-brandBlue underline">browse files</span>{" "}
            from your computer
          </p>
          <div className="mt-4 flex flex-wrap justify-center gap-2 text-xs text-slate-500">
            <span className="rounded-full bg-white px-3 py-1 shadow-sm">PDF</span>
            <span className="rounded-full bg-white px-3 py-1 shadow-sm">JPG / JPEG</span>
            <span className="rounded-full bg-white px-3 py-1 shadow-sm">PNG</span>
            <span className="rounded-full bg-white px-3 py-1 shadow-sm">
              Max {MAX_FILE_SIZE_MB} MB
            </span>
          </div>
        </div>

        {/* Validation or Upload Error */}
        {(validationError || uploadError) && (
          <div className="mt-4 flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
            <div>
              <p className="font-semibold">
                {validationError ? "Upload validation error" : "Upload failed"}
              </p>
              <p className="mt-0.5">{validationError || uploadError}</p>
            </div>
          </div>
        )}

        {/* Selected File Summary & Action */}
        {selectedFile && (
          <div className="mt-6 flex flex-col justify-between gap-4 rounded-xl border border-slate-200 bg-surface/50 p-4 sm:flex-row sm:items-center">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-navy text-white">
                {selectedFile.name.toLowerCase().endsWith(".pdf") ? (
                  <FileText className="h-5 w-5" />
                ) : (
                  <ImageIcon className="h-5 w-5" />
                )}
              </div>
              <div>
                <p className="font-semibold text-navy">{selectedFile.name}</p>
                <p className="text-xs text-slate-500">
                  {formatBytes(selectedFile.size)} •{" "}
                  {selectedFile.type || "Engineering Drawing"}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={handleUpload}
              disabled={isUploading}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-brandBlue px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-navy disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isUploading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Uploading {uploadProgress}%</span>
                </>
              ) : (
                <>
                  <CloudUpload className="h-4 w-4" />
                  <span>Upload &amp; Process</span>
                </>
              )}
            </button>
          </div>
        )}

        {/* Upload progress bar */}
        {isUploading && (
          <div className="mt-4">
            <div className="mb-1 flex justify-between text-xs font-semibold text-slate-600">
              <span>Uploading original drawing to Supabase Storage...</span>
              <span>{uploadProgress}%</span>
            </div>
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200">
              <div
                className="h-full rounded-full bg-accent transition-all duration-200"
                style={{ width: `${uploadProgress}%` }}
              />
            </div>
          </div>
        )}
      </div>

      {/* Processing Status Card */}
      {(isUploading || activeDocument) && (
        <div className="rounded-2xl bg-white p-6 shadow-card sm:p-8">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-heading text-lg font-bold text-navy">
                Processing Pipeline Status
              </h3>
              <p className="text-sm text-slate-600">
                {activeDocument?.original_filename || selectedFile?.name}
              </p>
            </div>
            {activeDocument && (
              <span
                className={`rounded-full px-3 py-1 text-xs font-semibold uppercase tracking-wide ${
                  activeDocument.status === "failed"
                    ? "bg-red-100 text-red-700"
                    : activeDocument.status === "ready"
                    ? "bg-emerald-100 text-emerald-700"
                    : "bg-amber-100 text-amber-800"
                }`}
              >
                {activeDocument.status.replace("_", " ")}
              </span>
            )}
          </div>

          {/* 5-stage progress stepper */}
          <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-5">
            {PIPELINE_STEPS.map((step) => {
              const state = getStepState(currentStatus, step.key);
              return (
                <div
                  key={step.key}
                  className={`flex flex-col items-center rounded-xl border p-3 text-center transition ${
                    state === "done"
                      ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                      : state === "active"
                      ? "border-accent bg-amber-50 text-navy"
                      : state === "failed"
                      ? "border-red-200 bg-red-50 text-red-700"
                      : "border-slate-200 bg-slate-50 text-slate-400"
                  }`}
                >
                  {state === "done" ? (
                    <CheckCircle2 className="mb-1.5 h-5 w-5 text-emerald-600" />
                  ) : state === "active" ? (
                    <Loader2 className="mb-1.5 h-5 w-5 animate-spin text-accent" />
                  ) : (
                    <div className="mb-1.5 h-5 w-5 rounded-full border-2 border-current opacity-40" />
                  )}
                  <span className="text-xs font-semibold">{step.label}</span>
                </div>
              );
            })}
          </div>

          {activeDocument?.status_message && (
            <div className="mt-5 rounded-xl bg-surface p-4 text-sm text-navy">
              <p className="font-semibold">Status Details</p>
              <p className="mt-1 text-slate-700">{activeDocument.status_message}</p>
              <p className="mt-2 text-xs text-slate-500">
                Document ID: <code className="font-mono">{activeDocument.id}</code> •
                Storage Path:{" "}
                <code className="font-mono">{activeDocument.storage_path}</code>
              </p>
            </div>
          )}

          {activeDocument?.error_message && (
            <div className="mt-4 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
              {activeDocument.error_message}
            </div>
          )}

          {activeDocument && (
            <div className="mt-5 flex justify-end">
              <button
                type="button"
                onClick={() => onOpenChat?.(activeDocument)}
                className="inline-flex items-center gap-2 rounded-xl bg-navy px-4 py-2 text-sm font-semibold text-white transition hover:bg-brandBlue"
              >
                <span>Open Drawing Workspace</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

