import { useCallback, useEffect, useRef, useState } from "react";

const MIN_ZOOM = 0.4;
const MAX_ZOOM = 4;

/**
 * Manages zoom, pan, mouse-wheel zooming, drag-panning, and displayed image
 * dimensions for accurate bounding-box overlay scaling.
 */
export function useZoomPan(resetKey) {
  const containerRef = useRef(null);
  const imageRef = useRef(null);

  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const dragOriginRef = useRef({ x: 0, y: 0 });
  const [displayedSize, setDisplayedSize] = useState({ width: 0, height: 0 });

  const measureImage = useCallback(() => {
    const img = imageRef.current;
    if (!img) {
      setDisplayedSize({ width: 0, height: 0 });
      return;
    }
    setDisplayedSize({
      width: img.clientWidth,
      height: img.clientHeight,
    });
  }, []);

  const resetView = useCallback(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, []);

  useEffect(() => {
    resetView();
    setDisplayedSize({ width: 0, height: 0 });
  }, [resetKey, resetView]);

  // Keep displayedSize synced when container resizes
  useEffect(() => {
    const img = imageRef.current;
    if (!img || typeof ResizeObserver === "undefined") {
      return undefined;
    }
    const observer = new ResizeObserver(() => {
      measureImage();
    });
    observer.observe(img);
    return () => observer.disconnect();
  }, [measureImage, resetKey]);

  // Non-passive wheel listener so preventDefault stops page scroll during zoom
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return undefined;

    function handleWheel(event) {
      event.preventDefault();
      const delta = event.deltaY < 0 ? 0.15 : -0.15;
      setZoom((prev) =>
        Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, +(prev + delta).toFixed(2)))
      );
    }

    container.addEventListener("wheel", handleWheel, { passive: false });
    return () => container.removeEventListener("wheel", handleWheel);
  }, [resetKey]);

  const zoomIn = useCallback(() => {
    setZoom((z) => Math.min(MAX_ZOOM, +(z + 0.2).toFixed(2)));
  }, []);

  const zoomOut = useCallback(() => {
    setZoom((z) => Math.max(MIN_ZOOM, +(z - 0.2).toFixed(2)));
  }, []);

  const fitToWidth = useCallback(() => {
    const container = containerRef.current;
    const img = imageRef.current;
    if (!container || !img || img.clientWidth === 0) {
      resetView();
      return;
    }
    const targetScale = (container.clientWidth - 32) / img.clientWidth;
    setZoom(Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, +targetScale.toFixed(2))));
    setPan({ x: 0, y: 0 });
  }, [resetView]);

  const onMouseDown = useCallback(
    (event) => {
      if (event.button !== 0) return;
      setIsDragging(true);
      dragOriginRef.current = {
        x: event.clientX - pan.x,
        y: event.clientY - pan.y,
      };
    },
    [pan.x, pan.y]
  );

  const onMouseMove = useCallback(
    (event) => {
      if (!isDragging) return;
      setPan({
        x: event.clientX - dragOriginRef.current.x,
        y: event.clientY - dragOriginRef.current.y,
      });
    },
    [isDragging]
  );

  const stopDragging = useCallback(() => {
    setIsDragging(false);
  }, []);

  return {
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
    mouseHandlers: {
      onMouseDown,
      onMouseMove,
      onMouseUp: stopDragging,
      onMouseLeave: stopDragging,
    },
  };
}
