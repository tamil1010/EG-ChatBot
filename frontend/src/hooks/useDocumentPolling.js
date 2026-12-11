import { useEffect } from "react";
import { getDocumentStatus } from "../api/client";

const TERMINAL_STATUSES = new Set(["ready", "failed"]);

/**
 * Polls GET /api/documents/{id}/status every 2 seconds until the document
 * reaches a terminal status ("ready" or "failed"), aborting in-flight
 * requests on unmount or document change.
 */
export function useDocumentPolling(documentId, currentStatus, onStatusUpdate) {
  useEffect(() => {
    if (!documentId || TERMINAL_STATUSES.has(currentStatus)) {
      return undefined;
    }

    let cancelled = false;
    let activeController = null;

    async function pollOnce() {
      if (cancelled) return;
      activeController?.abort();
      activeController = new AbortController();

      try {
        const statusData = await getDocumentStatus(documentId, {
          signal: activeController.signal,
        });
        if (!cancelled && statusData) {
          onStatusUpdate?.(statusData);
        }
      } catch (err) {
        if (err?.name !== "AbortError") {
          // Keep polling on transient network glitches
        }
      }
    }

    const intervalId = setInterval(pollOnce, 2000);

    return () => {
      cancelled = true;
      clearInterval(intervalId);
      activeController?.abort();
    };
  }, [documentId, currentStatus, onStatusUpdate]);
}
