import { useCallback, useEffect, useRef, useState } from "react";
import { getDocumentMessages, sendChatQuestion } from "../api/client";

const NOT_IMPLEMENTED_MESSAGE =
  "Question answering is still being built. Your drawing has been processed and is ready.";

/**
 * Manages persisted chat history loading, question submission, 501 fallback,
 * retry handling, and request cancellation when switching documents.
 */
export function useChat(documentId, onAnswerHighlights) {
  const [messages, setMessages] = useState([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [lastQuestion, setLastQuestion] = useState(null);

  const sendControllerRef = useRef(null);

  useEffect(() => {
    sendControllerRef.current?.abort();
    setSending(false);
    setError("");
    setLastQuestion(null);

    if (!documentId) {
      setMessages([]);
      setLoadingHistory(false);
      return undefined;
    }

    const controller = new AbortController();
    let cancelled = false;
    setLoadingHistory(true);

    getDocumentMessages(documentId, { signal: controller.signal })
      .then((res) => {
        if (!cancelled) {
          setMessages(res?.messages || []);
        }
      })
      .catch((err) => {
        if (!cancelled && err?.name !== "AbortError") {
          setMessages([]);
          setError(err.detail || err.message || "Failed to load chat history.");
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoadingHistory(false);
        }
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [documentId]);

  useEffect(() => {
    return () => {
      sendControllerRef.current?.abort();
    };
  }, []);

  const ask = useCallback(
    async (rawQuestion, pageNumber) => {
      const question = rawQuestion.trim();
      if (!documentId || !question || sending) {
        return false;
      }

      sendControllerRef.current?.abort();
      const controller = new AbortController();
      sendControllerRef.current = controller;

      setError("");
      setLastQuestion({ question, pageNumber });
      setSending(true);

      const tempId = `temp-user-${Date.now()}`;
      const optimisticUser = {
        id: tempId,
        role: "user",
        content: question,
        evidence: [],
        highlight_boxes: [],
        is_uncertain: false,
        created_at: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, optimisticUser]);

      try {
        const res = await sendChatQuestion(
          documentId,
          question,
          pageNumber,
          { signal: controller.signal }
        );

        const assistantMsg = {
          id: res.message_id || `assistant-${Date.now()}`,
          role: "assistant",
          content: res.answer,
          evidence: res.evidence || [],
          highlight_boxes: res.highlight_boxes || [],
          is_uncertain: Boolean(res.is_uncertain),
          created_at: res.created_at || new Date().toISOString(),
        };

        setMessages((prev) => [...prev, assistantMsg]);
        setLastQuestion(null);

        if (assistantMsg.highlight_boxes.length > 0) {
          onAnswerHighlights?.(assistantMsg.highlight_boxes);
        }
        return true;
      } catch (err) {
        if (err?.name === "AbortError") {
          return false;
        }
        if (err?.status === 501) {
          const placeholderAssistant = {
            id: `assistant-501-${Date.now()}`,
            role: "assistant",
            content: NOT_IMPLEMENTED_MESSAGE,
            evidence: [],
            highlight_boxes: [],
            is_uncertain: false,
            created_at: new Date().toISOString(),
          };
          setMessages((prev) => [...prev, placeholderAssistant]);
          setLastQuestion(null);
          return true;
        }

        // Remove optimistic message on failure so user can retry cleanly
        setMessages((prev) => prev.filter((m) => m.id !== tempId));
        setError(err?.detail || err?.message || "Failed to send question.");
        return false;
      } finally {
        setSending(false);
      }
    },
    [documentId, sending, onAnswerHighlights]
  );

  const retry = useCallback(() => {
    if (!lastQuestion) return;
    ask(lastQuestion.question, lastQuestion.pageNumber);
  }, [lastQuestion, ask]);

  const dismissError = useCallback(() => {
    setError("");
  }, []);

  return {
    messages,
    loadingHistory,
    sending,
    error,
    canRetry: Boolean(lastQuestion),
    ask,
    retry,
    dismissError,
  };
}
