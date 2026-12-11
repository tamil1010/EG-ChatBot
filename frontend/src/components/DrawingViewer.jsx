import { useEffect, useState } from "react";
import { Maximize2, RotateCcw, ZoomIn, ZoomOut } from "lucide-react";
import { getDocumentExtraction, getDocumentPage } from "../api/client";
import { useZoomPan } from "../hooks/useZoomPan";
import EmptyState from "./EmptyState";
import ErrorAlert from "./ErrorAlert";
import ExtractionDrawer from "./ExtractionDrawer";
import HighlightOverlay from "./HighlightOverlay";
import PageControls from "./PageControls";
import StatusStepper from "./StatusStepper";

export default function DrawingViewer({
  document,
  currentPage,
  onPageChange,
  highlights,
  onSelectHighlight,
  onClearHighlights,
  onTryAnotherFile,
}) {
  const [pageInfo, setPageInfo] = useState(null);
  const [loadingPage, setLoadingPage] = useState(false);
  const [pageError, setPageError] = useState("");
  const [imageLoaded, setImageLoaded] = useState(false);
  const [imageLoadError, setImageLoadError] = useState(false);

  const [extraction, setExtraction] = useState(null);
  const [loadingExtraction, setLoadingExtraction] = useState(false);
  const [extractionError, setExtractionError] = useState("");

  const resetKey = `${document?.id || "none"}-${currentPage}`;
  const {
    containerRef,
    imageRef,
    zoom,
    pan,
    isDragging,
    displayedSize,
    measureImage,
    zoomIn,
    zoomOut,
    fitToWidth,
    resetView,
    mouseHandlers,
  } = useZoomPan(resetKey);

  // Fetch page metadata (image_url, width, height)
  useEffect(() => {
    setPageInfo(null);
    setPageError("");
    setImageLoaded(false);
    setImageLoadError(false);

    if (!document?.id || (document.status !== "ready" && (document.page_count || 0) === 0)) {
      setLoadingPage(false);
      return undefined;
    }

    const controller = new AbortController();
    let cancelled = false;
    setLoadingPage(true);

    getDocumentPage(document.id, currentPage, { signal: controller.signal })
      .then((info) => {
        if (!cancelled) {
          setPageInfo(info);
        }
      })
      .catch((err) => {
        if (!cancelled && err?.name !== "AbortError") {
          setPageError(err?.detail || err?.message || "Failed to load drawing page.");
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoadingPage(false);
        }
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [document?.id, document?.status, document?.page_count, currentPage]);

  // Fetch extracted detections and OCR text when document is ready
  const fetchExtraction = (signal) => {
    if (!document?.id || document.status !== "ready") {
      setExtraction(null);
      setExtractionError("");
      setLoadingExtraction(false);
      return;
    }
    setLoadingExtraction(true);
    setExtractionError("");
    getDocumentExtraction(document.id, { signal })
      .then((data) => {
        setExtraction(data);
      })
      .catch((err) => {
        if (err?.name !== "AbortError") {
          setExtractionError(
            err?.detail || err?.message || "Failed to load extracted items."
          );
        }
      })
      .finally(() => {
        setLoadingExtraction(false);
      });
  };

  useEffect(() => {
    const controller = new AbortController();
    fetchExtraction(controller.signal);
    return () => controller.abort();
  }, [document?.id, document?.status]);

  if (!document) {
    return (
      <main className="flex min-h-0 min-w-0 w-full flex-1 flex-col gap-4 overflow-hidden">
        <EmptyState />
      </main>
    );
  }

  const naturalWidth = imageRef.current?.naturalWidth || pageInfo?.width || 0;
  const naturalHeight = imageRef.current?.naturalHeight || pageInfo?.height || 0;
  const showSkeleton =
    loadingPage || (Boolean(pageInfo?.image_url) && !imageLoaded && !imageLoadError);

  return (
    <main className="flex min-h-0 min-w-0 w-full flex-1 flex-col gap-3 overflow-hidden">
      <StatusStepper document={document} onTryAnotherFile={onTryAnotherFile} />

      {/* Main viewer card */}
      <section
        aria-label="Drawing viewer"
        className="flex min-h-0 min-w-0 w-full flex-1 flex-col rounded-2xl bg-white p-4 shadow-card"
      >
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div className="min-w-0">
            <h2
              title={document.original_filename}
              className="truncate font-heading text-base font-bold text-navy"
            >
              {document.original_filename}
            </h2>
            <p className="text-xs text-slate-500">
              {naturalWidth && naturalHeight
                ? `${naturalWidth} × ${naturalHeight} px`
                : `Status: ${document.status}`}
              {highlights?.length > 0 && (
                <button
                  type="button"
                  onClick={onClearHighlights}
                  className="ml-2 font-semibold text-brandBlue hover:underline"
                >
                  Clear highlights ({highlights.length})
                </button>
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <PageControls
              currentPage={currentPage}
              pageCount={document.page_count}
              onPageChange={onPageChange}
            />

            <div className="flex items-center gap-1 rounded-xl border border-slate-200 bg-surface/50 p-1">
              <button
                type="button"
                onClick={zoomOut}
                aria-label="Zoom out"
                title="Zoom out"
                className="rounded-lg p-1.5 text-navy transition hover:bg-white"
              >
                <ZoomOut className="h-4 w-4" />
              </button>
              <span className="min-w-[44px] text-center text-xs font-semibold text-navy">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                onClick={zoomIn}
                aria-label="Zoom in"
                title="Zoom in"
                className="rounded-lg p-1.5 text-navy transition hover:bg-white"
              >
                <ZoomIn className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={fitToWidth}
                aria-label="Fit to width"
                title="Fit to width"
                className="rounded-lg p-1.5 text-navy transition hover:bg-white"
              >
                <Maximize2 className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={resetView}
                aria-label="Reset view"
                title="Reset view"
                className="rounded-lg p-1.5 text-navy transition hover:bg-white"
              >
                <RotateCcw className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>

        {/* Pan/Zoom canvas */}
        <div
          ref={containerRef}
          {...mouseHandlers}
          className={`relative flex min-h-[260px] flex-1 items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-surface/70 select-none ${
            isDragging ? "cursor-grabbing" : "cursor-grab"
          }`}
        >
          {pageError ? (
            <div className="max-w-md p-4">
              <ErrorAlert title="Unable to load page" message={pageError} />
            </div>
          ) : imageLoadError ? (
            <div className="max-w-md p-4">
              <ErrorAlert
                title="Image failed to render"
                message="The page image could not be loaded from the backend."
              />
            </div>
          ) : document.status !== "ready" && !pageInfo ? (
            <div className="p-6 text-center text-xs text-slate-500">
              {document.status === "failed"
                ? "Drawing preview unavailable due to processing failure."
                : "Drawing preview will appear as soon as page rendering completes..."}
            </div>
          ) : (
            <>
              {showSkeleton && (
                <div
                  aria-label="Loading drawing image"
                  className="absolute inset-4 animate-pulse rounded-xl bg-slate-200/80"
                />
              )}

              {pageInfo?.image_url && (
                <div
                  style={{
                    transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
                    transformOrigin: "center center",
                  }}
                  className={`relative inline-block transition-transform duration-75 ${
                    imageLoaded ? "opacity-100" : "opacity-0"
                  }`}
                >
                  <img
                    ref={imageRef}
                    src={pageInfo.image_url}
                    alt={`${document.original_filename} page ${currentPage}`}
                    draggable={false}
                    onLoad={() => {
                      setImageLoaded(true);
                      measureImage();
                    }}
                    onError={() => {
                      setImageLoadError(true);
                      setImageLoaded(false);
                    }}
                    className="max-h-[60vh] max-w-full rounded bg-white shadow-sm"
                  />

                  <HighlightOverlay
                    highlights={highlights}
                    currentPage={currentPage}
                    naturalWidth={naturalWidth}
                    naturalHeight={naturalHeight}
                    displayedWidth={displayedSize.width}
                    displayedHeight={displayedSize.height}
                  />
                </div>
              )}
            </>
          )}
        </div>
      </section>

      <ExtractionDrawer
        extraction={extraction}
        loading={loadingExtraction}
        error={extractionError}
        onRetry={() => fetchExtraction()}
        onSelectHighlight={onSelectHighlight}
      />
    </main>
  );
}
