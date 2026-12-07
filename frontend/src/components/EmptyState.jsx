import { Compass, FileText, MessageSquareText, Sparkles } from "lucide-react";

export default function EmptyState({
  title = "Upload a drawing to get started",
  description = "Drop a PDF, JPG, or PNG engineering drawing on the left to inspect detected components, extracted text, and ask evidence-grounded questions.",
  variant = "viewer",
}) {
  if (variant === "compact") {
    return (
      <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-200 bg-surface/50 px-5 py-8 text-center">
        <FileText className="mb-2 h-7 w-7 text-slate-400" />
        <p className="text-sm font-semibold text-navy">{title}</p>
        {description && (
          <p className="mt-1 max-w-xs text-xs text-slate-500">{description}</p>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-1 flex-col items-center justify-center rounded-2xl bg-white p-10 text-center shadow-card">
      <div className="relative mb-6 flex items-center justify-center">
        <div className="flex h-20 w-20 items-center justify-center rounded-2xl bg-surface text-navy shadow-sm">
          <FileText className="h-10 w-10 text-brandBlue" />
        </div>
        <div className="absolute -right-4 -top-3 flex h-9 w-9 items-center justify-center rounded-xl bg-accent text-navy shadow-sm">
          <Compass className="h-5 w-5" />
        </div>
        <div className="absolute -bottom-3 -left-4 flex h-9 w-9 items-center justify-center rounded-xl bg-navy text-white shadow-sm">
          <MessageSquareText className="h-4 w-4" />
        </div>
        <Sparkles className="absolute -bottom-2 -right-5 h-5 w-5 text-accent" />
      </div>

      <h2 className="font-heading text-2xl font-bold text-navy">{title}</h2>
      <p className="mt-2 max-w-md text-sm text-slate-600">{description}</p>
    </div>
  );
}
