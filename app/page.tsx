"use client";

import dynamic from "next/dynamic";

// The app reads localStorage on first render, so it runs on the client only.
// Until it loads, the server-rendered welcome below is what's in the HTML — so the page's
// main text is readable before any JavaScript runs.
const PauseApp = dynamic(() => import("./PauseApp"), {
  ssr: false,
  loading: () => <StaticWelcome />,
});

const STEPS = [
  { icon: "🎯", label: "Set your goal" },
  { icon: "⏸️", label: "Pause before you buy" },
  { icon: "💚", label: "Keep what matters" },
];

function StaticWelcome() {
  return (
    <div className="mx-auto flex min-h-full w-full max-w-md flex-col px-5 pb-10 pt-8 sm:pt-14">
      <header className="mb-6">
        <div className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-forest text-white">
            <svg width="14" height="14" viewBox="0 0 14 14" fill="currentColor" aria-hidden>
              <rect x="2" y="1" width="3.5" height="12" rx="1.2" />
              <rect x="8.5" y="1" width="3.5" height="12" rx="1.2" />
            </svg>
          </span>
          <span className="leading-tight">
            <span className="block text-lg font-semibold tracking-tight">Wyroe Pause</span>
            <span className="block text-xs text-muted">Save for what matters</span>
          </span>
        </div>
      </header>

      <main className="flex-1">
        <section className="rounded-3xl bg-white/80 p-6 shadow-[0_8px_30px_rgba(31,77,58,0.08)] ring-1 ring-forest/5 backdrop-blur sm:p-8">
          <h1 className="text-[32px] font-semibold leading-[1.1] tracking-tight">Protect your savings goal from impulse buys.</h1>
          <p className="mt-4 text-[17px] leading-relaxed text-muted">Set a goal. Pause before you buy. See what it really costs.</p>

          <ol className="mt-8 flex items-start justify-between gap-1" aria-label="How it works">
            {STEPS.map((s, i) => (
              <li key={s.label} className="flex flex-1 items-start">
                <div className="flex flex-1 flex-col items-center text-center">
                  <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-forest-light text-2xl" aria-hidden>
                    {s.icon}
                  </span>
                  <span className="mt-2 text-xs font-medium leading-snug text-ink">{s.label}</span>
                </div>
                {i < STEPS.length - 1 && (
                  <span className="mt-3.5 text-muted/60" aria-hidden>
                    →
                  </span>
                )}
              </li>
            ))}
          </ol>

          <p className="mt-8 text-center text-xs leading-relaxed text-muted">
            🔒 No account. No bank login. Your data never leaves your device.
          </p>
        </section>
      </main>

      <footer className="mt-10 text-center text-xs text-muted">
        Part of Wyroe · Join the beta at{" "}
        <a href="https://wyroe.com" target="_blank" rel="noopener noreferrer" className="font-medium text-forest hover:underline">
          wyroe.com
        </a>
      </footer>
    </div>
  );
}

export default function Page() {
  return <PauseApp />;
}
