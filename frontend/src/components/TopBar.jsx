export default function TopBar({ healthState }) {
  const isOk = healthState?.status === "ok";
  const isChecking = healthState?.status === "checking";

  return (
    <header className="relative shrink-0 overflow-hidden border-b border-cyan-400/60 bg-gradient-to-r from-[#04121A] via-[#061F2C] to-[#052936] text-white shadow-[0_4px_20px_rgba(6,182,212,0.22)]">
      {/* Subtle blueprint grid background */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-20"
        style={{
          backgroundImage:
            "linear-gradient(to right, rgba(34,211,238,0.18) 1px, transparent 1px), linear-gradient(to bottom, rgba(34,211,238,0.18) 1px, transparent 1px)",
          backgroundSize: "24px 24px",
        }}
      />

      {/* Glowing cyan circuit traces on the right */}
      <svg
        aria-hidden="true"
        viewBox="0 0 600 80"
        preserveAspectRatio="none"
        className="pointer-events-none absolute right-0 top-0 h-full w-2/3 opacity-85 sm:w-1/2"
      >
        <defs>
          <filter id="cyanGlow" x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation="2" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>
        <g
          fill="none"
          stroke="#22D3EE"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
          filter="url(#cyanGlow)"
        >
          <path d="M210 2 L245 2 L272 22 L430 22 L452 10 L600 10" opacity="0.85" />
          <path d="M310 78 L348 48 L470 48 L495 34 L600 34" opacity="0.9" />
          <path d="M395 78 L425 60 L540 60 L562 48 L600 48" opacity="0.7" />
          <path d="M465 2 L505 26 L600 26" opacity="0.55" />
          <circle cx="430" cy="22" r="3" fill="#061F2C" />
          <circle cx="348" cy="48" r="2.8" fill="#22D3EE" />
          <circle cx="495" cy="34" r="3.2" fill="#061F2C" />
          <circle cx="425" cy="60" r="2.5" fill="#22D3EE" />
        </g>
      </svg>

      {/* Content row */}
      <div className="relative z-10 flex items-center justify-between gap-4 px-4 py-3 sm:px-6">
        <div className="flex items-center gap-3.5">
          {/* Glowing cyan blueprint & gear SVG icon */}
          <div className="flex h-10 w-10 shrink-0 items-center justify-center drop-shadow-[0_0_8px_rgba(34,211,238,0.85)]">
            <svg
              viewBox="0 0 48 48"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              className="h-9 w-9"
              aria-hidden="true"
            >
              {/* Blueprint sheet */}
              <path
                d="M10 10C10 8.343 11.343 7 13 7H35C36.657 7 38 8.343 38 10V24"
                stroke="#22D3EE"
                strokeWidth="2"
                strokeLinecap="round"
              />
              <path
                d="M10 10V37C10 38.657 11.343 40 13 40H26"
                stroke="#22D3EE"
                strokeWidth="2"
                strokeLinecap="round"
              />
              <rect
                x="7"
                y="9"
                width="4"
                height="28"
                rx="2"
                stroke="#22D3EE"
                strokeWidth="1.8"
              />
              {/* P&ID schematic boxes inside blueprint */}
              <rect
                x="16"
                y="14"
                width="6"
                height="5"
                rx="1"
                stroke="#22D3EE"
                strokeWidth="1.6"
              />
              <rect
                x="26"
                y="14"
                width="6"
                height="5"
                rx="1"
                stroke="#22D3EE"
                strokeWidth="1.6"
              />
              <rect
                x="16"
                y="24"
                width="6"
                height="5"
                rx="1"
                stroke="#22D3EE"
                strokeWidth="1.6"
              />
              <path
                d="M22 16.5H26M19 19V24M22 26.5H27V19"
                stroke="#22D3EE"
                strokeWidth="1.4"
                strokeLinecap="round"
              />
              {/* Mechanical gear */}
              <circle
                cx="34"
                cy="34"
                r="6.5"
                fill="#061F2C"
                stroke="#22D3EE"
                strokeWidth="2"
              />
              <circle cx="34" cy="34" r="2.6" stroke="#22D3EE" strokeWidth="1.8" />
              <path
                d="M34 25.5V27.5M34 40.5V42.5M25.5 34H27.5M40.5 34H42.5M28 28L29.5 29.5M38.5 38.5L40 40M40 28L38.5 29.5M29.5 38.5L28 40"
                stroke="#22D3EE"
                strokeWidth="2"
                strokeLinecap="round"
              />
            </svg>
          </div>

          {/* Glowing vertical divider */}
          <div
            aria-hidden="true"
            className="hidden h-9 w-px bg-gradient-to-b from-transparent via-cyan-400/75 to-transparent sm:block"
          />

          <div>
            <h1 className="font-heading text-lg font-bold tracking-wide text-white drop-shadow-[0_0_8px_rgba(34,211,238,0.25)] sm:text-xl">
              Engineering Drawing Chatbot
            </h1>
            <p className="text-xs text-cyan-100/80">Ask questions about your drawings</p>
          </div>
        </div>

        <div
          className="flex items-center gap-2 rounded-full border border-cyan-400/35 bg-[#04141C]/85 px-3 py-1.5 text-xs font-semibold backdrop-blur-sm"
          aria-live="polite"
        >
          <span
            className={`h-2.5 w-2.5 rounded-full ${
              isChecking
                ? "animate-pulse bg-accent"
                : isOk
                ? "bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.9)]"
                : "bg-red-400 shadow-[0_0_6px_rgba(248,113,113,0.9)]"
            }`}
          />
          <span className="text-cyan-50">
            {isChecking
              ? "Checking backend..."
              : isOk
              ? "Backend connected"
              : "Backend unreachable"}
          </span>
        </div>
      </div>
    </header>
  );
}
