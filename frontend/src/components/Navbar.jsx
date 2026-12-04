import { FileUp, History, MessageSquareText, Compass } from "lucide-react";

const NAV_ITEMS = [
  { id: "upload", label: "Upload Drawing", icon: FileUp },
  { id: "chat", label: "Drawing Chat", icon: MessageSquareText },
  { id: "history", label: "History", icon: History },
];

export default function Navbar({ activeTab, onSelectTab, health }) {
  return (
    <header className="bg-navy text-white shadow-md">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-6 lg:px-8">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent text-navy shadow-sm">
            <Compass className="h-6 w-6" />
          </div>
          <div>
            <h1 className="font-heading text-xl font-bold tracking-wide text-white sm:text-2xl">
              Engineering Drawing Chatbot
            </h1>
            <p className="text-xs text-slate-300">
              Evidence-grounded Q&amp;A for P&amp;IDs, schematics, and CAD drawings
            </p>
          </div>
        </div>

        <nav className="flex items-center gap-2">
          {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
            const isActive = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => onSelectTab(id)}
                className={`flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-semibold transition ${
                  isActive
                    ? "bg-accent text-navy shadow-sm"
                    : "text-slate-200 hover:bg-white/10 hover:text-white"
                }`}
              >
                <Icon className="h-4 w-4" />
                <span>{label}</span>
              </button>
            );
          })}
        </nav>

        <div className="hidden items-center gap-2 rounded-full bg-white/10 px-3 py-1.5 text-xs md:flex">
          <span
            className={`h-2 w-2 rounded-full ${
              health?.status === "ok" ? "bg-emerald-400" : "bg-amber-400"
            }`}
          />
          <span className="text-slate-200">
            {health?.status === "ok"
              ? `API Online • Phase ${health.phase}`
              : "API Offline"}
          </span>
        </div>
      </div>
    </header>
  );
}

