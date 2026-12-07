const DEFAULT_QUESTIONS = [
  "What is the ID of the pump?",
  "List all valves",
  "What are the pipe sizes?",
  "Which components are connected to the motor?",
];

export default function SuggestedQuestions({
  disabled,
  onSelect,
  questions = DEFAULT_QUESTIONS,
}) {
  return (
    <div className="rounded-2xl bg-white p-4 text-center shadow-card">
      <div className="mx-auto mb-2 flex h-10 w-10 items-center justify-center rounded-xl bg-brandBlue/10 text-xl">
        <span aria-hidden="true">🤖</span>
      </div>
      <h3 className="font-heading text-base font-bold text-navy">
        Ask about this drawing
      </h3>
      <p className="mt-1 text-xs text-slate-600">
        Answers cite supporting detections and labels directly from your drawing.
      </p>

      <div className="mt-3 flex flex-wrap justify-center gap-2">
        {questions.map((question) => (
          <button
            key={question}
            type="button"
            disabled={disabled}
            onClick={() => onSelect?.(question)}
            className="rounded-full border border-brandBlue/30 bg-surface/60 px-3 py-1.5 text-xs font-semibold text-brandBlue transition hover:border-brandBlue hover:bg-brandBlue/10 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {question}
          </button>
        ))}
      </div>
    </div>
  );
}
