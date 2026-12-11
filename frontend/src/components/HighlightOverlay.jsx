/**
 * Renders scaled bounding-box highlights over the drawing image.
 * Original pixel coordinates are scaled by (displayedWidth / naturalWidth)
 * so boxes stay aligned across responsive sizing, zoom, and pan.
 */
export default function HighlightOverlay({
  highlights,
  currentPage,
  naturalWidth,
  naturalHeight,
  displayedWidth,
  displayedHeight,
}) {
  if (
    !highlights?.length ||
    !naturalWidth ||
    !naturalHeight ||
    !displayedWidth ||
    !displayedHeight
  ) {
    return null;
  }

  const pageBoxes = highlights.filter(
    (item) => (item.page_number || 1) === currentPage && item.bbox
  );
  if (pageBoxes.length === 0) return null;

  const scaleX = displayedWidth / naturalWidth;
  const scaleY = displayedHeight / naturalHeight;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-visible"
    >
      {pageBoxes.map((box, index) => {
        const left = box.bbox.x1 * scaleX;
        const top = box.bbox.y1 * scaleY;
        const width = Math.max(4, (box.bbox.x2 - box.bbox.x1) * scaleX);
        const height = Math.max(4, (box.bbox.y2 - box.bbox.y1) * scaleY);
        const isOcr = box.kind === "ocr";

        return (
          <div
            key={`${box.kind}-${box.label}-${index}`}
            style={{
              left: `${left}px`,
              top: `${top}px`,
              width: `${width}px`,
              height: `${height}px`,
            }}
            className={`absolute rounded border-2 transition-all ${
              isOcr
                ? "border-brandBlue bg-brandBlue/15"
                : "border-accent bg-accent/20"
            }`}
          >
            {box.label && (
              <span
                className={`absolute -top-5 left-0 max-w-[180px] truncate rounded px-1.5 py-0.5 text-[10px] font-bold leading-none shadow-sm ${
                  isOcr ? "bg-brandBlue text-white" : "bg-accent text-navy"
                }`}
              >
                {box.label}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}
