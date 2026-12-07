import { useEffect, useRef, useState } from "react";
import { Loader2, Send } from "lucide-react";
import EmptyState from "./EmptyState";
import ErrorAlert from "./ErrorAlert";
import MessageBubble from "./MessageBubble";
import SuggestedQuestions from "./SuggestedQuestions";

const MAX_QUESTION_LENGTH = 2000;

export default function ChatPanel({
  document,
  currentPage,
  messages,
  loadingHistory,
  sending,
  error,
  canRetry,
  onAsk,
  onRetry,
  onDismissError,
  onSelectEvidence,
  onShowAllHighlights,
}) {
  const [questionText, setQuestionText] = useState("");
  const endRef = useRef(null);

  const isReady = document?.status === "ready";
  const charCount = questionText.length;

  useEffect(() => {
    setQuestionText("");
  }, [document?.id]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length, sending]);

  async function submitCurrentQuestion() {
    const trimmed = questionText.trim();
    if (!trimmed || !isReady || sending) return;
    setQuestionText("");
    const ok = await onAsk?.(trimmed, currentPage);
    if (!ok) {
      setQuestionText(trimmed);
    }
  }

  function handleKeyDown(event) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      submitCurrentQuestion();
    }
  }

  return (
    <aside
      aria-label="Chat panel"
      className="flex h-full min-h-0 w-full min-w-0 flex-col overflow-hidden rounded-2xl bg-white shadow-card"
    >
      {/* Panel header */}
      <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
        <div className="flex items-center gap-2">
          <span
            aria-hidden="true"
            className="flex h-7 w-7 items-center justify-center rounded-lg bg-brandBlue/10 text-base"
          >
            🤖
          </span>
          <h2 className="font-heading text-base font-bold text-navy">Drawing Q&amp;A</h2>
        </div>
        {document && (
          <span className="rounded-full bg-surface px-2.5 py-0.5 text-[11px] font-semibold text-slate-600">
            Page {currentPage}
          </span>
        )}
      </div>

      {/* Message list */}
      <div
        aria-live="polite"
        className="min-h-0 flex-1 space-y-3 overflow-y-auto bg-surface/40 p-4"
      >
        {!document ? (
          <EmptyState
            variant="compact"
            title="Select or upload a drawing"
            description="Once a drawing is ready, ask questions about pumps, valves, dimensions, or component labels."
          />
        ) : loadingHistory ? (
          <div className="flex items-center justify-center py-10 text-xs text-slate-500">
            <Loader2 className="mr-2 h-4 w-4 animate-spin text-brandBlue" />
            <span>Loading chat history...</span>
          </div>
        ) : messages.length === 0 ? (
          <SuggestedQuestions
            disabled={!isReady || sending}
            onSelect={(q) => onAsk?.(q, currentPage)}
          />
        ) : (
          messages.map((msg) => (
            <MessageBubble
              key={msg.id}
              message={msg}
              onSelectEvidence={onSelectEvidence}
              onShowAllHighlights={onShowAllHighlights}
            />
          ))
        )}

        {sending && (
          <div className="flex items-start gap-2">
            <span
              aria-hidden="true"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white text-sm shadow-card"
            >
              🤖
            </span>
            <div className="inline-flex items-center gap-2 rounded-2xl rounded-bl-sm bg-white px-4 py-2.5 text-xs font-semibold text-navy shadow-card">
              <span className="flex gap-1">
                <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-brandBlue" />
                <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-brandBlue [animation-delay:150ms]" />
                <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-brandBlue [animation-delay:300ms]" />
              </span>
              <span>Inspecting drawing &amp; evidence...</span>
            </div>
          </div>
        )}

        <div ref={endRef} />
      </div>

      {/* Error banner + Input box */}
      <div className="space-y-2 border-t border-slate-100 p-3">
        {error && (
          <ErrorAlert
            title="Question failed"
            message={error}
            onRetry={canRetry ? onRetry : undefined}
            onDismiss={onDismissError}
          />
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            submitCurrentQuestion();
          }}
        >
          <div className="flex items-end gap-2">
            <textarea
              rows={2}
              value={questionText}
              maxLength={MAX_QUESTION_LENGTH}
              onChange={(e) => setQuestionText(e.target.value)}
              onKeyDown={handleKeyDown}
              disabled={!isReady || sending}
              aria-label="Ask a question about the drawing"
              placeholder={
                !document
                  ? "Select a drawing to ask questions..."
                  : !isReady
                  ? `Waiting for drawing (${document.status})...`
                  : "Ask a question (Enter to send, Shift+Enter for new line)"
              }
              className="min-h-[44px] flex-1 resize-none rounded-xl border border-slate-200 bg-surface/50 px-3 py-2 text-sm text-navy outline-none focus:border-brandBlue disabled:cursor-not-allowed disabled:opacity-60"
            />
            <button
              type="submit"
              disabled={!isReady || sending || !questionText.trim()}
              aria-label="Send question"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brandBlue text-white shadow-sm transition hover:bg-navy disabled:cursor-not-allowed disabled:opacity-50"
            >
              {sending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Send className="h-4 w-4" />
              )}
            </button>
          </div>
          <div className="mt-1 flex items-center justify-between text-[11px] text-slate-400">
            <span>
              {!document
                ? "No drawing selected"
                : isReady
                ? "Ready for questions"
                : "Chat unlocks once status is Ready"}
            </span>
            <span>
              {charCount} / {MAX_QUESTION_LENGTH}
            </span>
          </div>
        </form>
      </div>
    </aside>
  );
}
