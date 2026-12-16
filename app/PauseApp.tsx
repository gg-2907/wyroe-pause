"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  type Goal,
  type ItemImpact,
  daysUntil,
  fallbackCoachLine,
  podName,
  isoInDays,
  isoInMonths,
  itemImpact,
  plan,
  timeLeftLabel,
  weeksUntil,
} from "@/lib/goal";

type Item = { name: string; price: number; link: string };

type Decision = "saved" | "bought";
type HistoryEntry = { id: string; name: string; price: number; date: string; decision: Decision };

const GOAL_KEY = "wyroe-pause:goal";
const PROTECTED_KEY = "wyroe-pause:protected";
const HISTORY_KEY = "wyroe-pause:history";
const LEGACY_KEYS = ["wyroe-pause:setup", "wyroe-pause:saved"];
const CONFIRM_PHRASE = "I still want this";

const moneyCents = new Intl.NumberFormat(undefined, { style: "currency", currency: "USD" });
const moneyWhole = new Intl.NumberFormat(undefined, { style: "currency", currency: "USD", maximumFractionDigits: 0 });
// Whole amounts drop the ".00" ($3,000), others keep cents ($12.50).
const money = {
  format: (n: number) => (Number.isInteger(Math.round(n * 100) / 100) ? moneyWhole : moneyCents).format(n),
};

function loadGoal(): Goal | null {
  try {
    LEGACY_KEYS.forEach((k) => localStorage.removeItem(k));
    const raw = localStorage.getItem(GOAL_KEY);
    const g = raw ? (JSON.parse(raw) as Goal) : null;
    return g && g.name && g.target > 0 && g.deadline ? g : null;
  } catch {
    return null;
  }
}

function loadProtected(): number {
  return Number(localStorage.getItem(PROTECTED_KEY)) || 0;
}

function loadHistory(): HistoryEntry[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    const list = raw ? (JSON.parse(raw) as HistoryEntry[]) : [];
    return Array.isArray(list) ? list.filter((h) => h && typeof h.name === "string" && typeof h.price === "number") : [];
  } catch {
    return [];
  }
}

/** Newest first. */
function sortHistory(list: HistoryEntry[]): HistoryEntry[] {
  return [...list].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", ...(sameYear ? {} : { year: "numeric" }) });
}

function nameFromLink(link: string): string {
  try {
    const url = new URL(link);
    const slug = url.pathname.split("/").filter(Boolean).find((s) => /[a-z]-[a-z]/i.test(s));
    if (slug) return slug.replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()).slice(0, 60);
    return url.hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

function formatPercent(p: number): string {
  if (p > 0 && p < 1) return "<1%";
  return p < 10 ? `${p.toFixed(1).replace(/\.0$/, "")}%` : `${Math.round(p)}%`;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

function daysLeftLabel(iso: string): string {
  const days = daysUntil(iso);
  if (!Number.isFinite(days)) return "";
  if (days < 0) return "past your date";
  if (days === 0) return "due today";
  return `${plural(days, "day")} left`;
}

/** Keeps only digits and a single decimal point (max 2 decimals). */
function cleanMoney(raw: string): string {
  let s = raw.replace(/[^\d.]/g, "");
  const dot = s.indexOf(".");
  if (dot !== -1) s = s.slice(0, dot + 1) + s.slice(dot + 1).replace(/\./g, "").slice(0, 2);
  return s.slice(0, 10);
}

/* ---------- UI primitives ---------- */

function Card({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return (
    <section
      className={`rounded-3xl bg-white/80 p-6 shadow-[0_8px_30px_rgba(31,77,58,0.08)] ring-1 ring-forest/5 backdrop-blur sm:p-8 ${className}`}
    >
      {children}
    </section>
  );
}

function Field({
  label,
  hint,
  ...props
}: { label: string; hint?: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="block">
      <span className="text-sm font-medium text-ink">{label}</span>
      {hint && <span className="ml-1 text-xs text-muted">{hint}</span>}
      <input
        {...props}
        className="mt-1.5 w-full rounded-2xl border border-cream-dark bg-cream/60 px-4 py-3 text-base text-ink outline-none transition placeholder:text-muted/60 focus:border-forest focus:bg-white focus:ring-4 focus:ring-forest/10"
      />
    </label>
  );
}

function PrimaryButton(props: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      {...props}
      className={`w-full rounded-2xl bg-forest px-5 py-4 text-base font-semibold text-white shadow-sm transition hover:bg-forest-dark active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-40 ${props.className ?? ""}`}
    />
  );
}

/** Goal progress: "$150 of $500 · 6 weeks left". */
function GoalProgress({
  goal,
  saved = goal.saved,
  compact = false,
  daysMode = false,
}: {
  goal: Goal;
  saved?: number;
  compact?: boolean;
  /** Show "N days left" instead of the shorter "N weeks left". */
  daysMode?: boolean;
}) {
  const pct = goal.target > 0 ? Math.min((saved / goal.target) * 100, 100) : 0;
  const reached = saved >= goal.target;
  return (
    <div>
      {!compact && (
        <div className="flex items-baseline justify-between gap-3">
          <p className="min-w-0 truncate text-lg font-semibold tracking-tight">{podName(goal.name)}</p>
          <p className="shrink-0 text-sm font-semibold tabular-nums text-forest">{Math.round(pct)}%</p>
        </div>
      )}
      <div className="mt-2 h-3 w-full overflow-hidden rounded-full bg-cream-dark">
        <div className="h-full rounded-full bg-forest transition-all duration-1000 ease-out" style={{ width: `${pct}%` }} />
      </div>
      <p className="mt-2 text-sm text-muted">
        <span className="font-semibold tabular-nums text-ink">{money.format(saved)}</span> of {money.format(goal.target)}
        {" · "}
        {reached ? "🎉 Goal reached" : daysMode ? daysLeftLabel(goal.deadline) : timeLeftLabel(goal.deadline)}
      </p>
    </div>
  );
}

function Confetti() {
  const colors = ["#1f4d3a", "#f59e0b", "#86b49a", "#e8c07a", "#2f6e53"];
  return (
    <div className="pointer-events-none absolute inset-x-0 top-0 h-64 overflow-hidden" aria-hidden>
      {Array.from({ length: 28 }).map((_, i) => (
        <span
          key={i}
          className="confetti-piece absolute top-0 block h-2.5 w-1.5 rounded-sm"
          style={{
            left: `${(i * 37) % 100}%`,
            background: colors[i % colors.length],
            animationDelay: `${(i % 7) * 0.08}s`,
          }}
        />
      ))}
    </div>
  );
}

function MoneyInput({
  value,
  onValue,
  ...props
}: { value: string; onValue: (v: string) => void; ref?: React.Ref<HTMLInputElement> } & Omit<
  React.InputHTMLAttributes<HTMLInputElement>,
  "value" | "onChange"
>) {
  return (
    <div className="flex items-center rounded-2xl border-2 border-cream-dark bg-cream/60 px-5 transition focus-within:border-forest focus-within:bg-white focus-within:ring-4 focus-within:ring-forest/10">
      <span className="text-3xl font-semibold text-muted">$</span>
      <input
        {...props}
        type="text"
        inputMode="decimal"
        pattern="[0-9]*[.]?[0-9]*"
        autoComplete="off"
        value={value}
        onChange={(e) => onValue(cleanMoney(e.target.value))}
        className="w-full min-w-0 bg-transparent py-4 pl-2 text-4xl font-semibold tabular-nums text-ink outline-none placeholder:text-muted/40"
      />
    </div>
  );
}

const bigInputClass =
  "w-full rounded-2xl border-2 border-cream-dark bg-cream/60 px-5 py-4 text-2xl font-semibold text-ink outline-none transition placeholder:text-muted/40 focus:border-forest focus:bg-white focus:ring-4 focus:ring-forest/10";

const STEP_COUNT = 4;

function ProgressDots({ step }: { step: number }) {
  return (
    <div className="flex items-center gap-2" aria-label={step < STEP_COUNT ? `Step ${step + 1} of ${STEP_COUNT}` : "Setup complete"}>
      {Array.from({ length: STEP_COUNT }).map((_, i) => (
        <span
          key={i}
          className={`h-2.5 rounded-full transition-all duration-300 ${
            i === step ? "w-6 bg-forest" : i < step ? "w-2.5 bg-forest" : "w-2.5 bg-cream-dark"
          }`}
        />
      ))}
    </div>
  );
}

/* ---------- Setup flow ---------- */

type GoalValues = { name: string; target: string; deadline: string; saved: string };

const EMPTY_GOAL: GoalValues = { name: "", target: "", deadline: "", saved: "" };

const DATE_CHIPS = [
  { label: "2 weeks", iso: () => isoInDays(14) },
  { label: "1 month", iso: () => isoInMonths(1) },
  { label: "3 months", iso: () => isoInMonths(3) },
];

function stepValid(step: number, v: GoalValues): boolean {
  switch (step) {
    case 0:
      return v.name.trim().length > 0;
    case 1:
      return Number(v.target) > 0;
    case 2:
      return daysUntil(v.deadline) >= 1;
    case 3:
      return v.saved !== "" && Number(v.saved) >= 0 && Number(v.saved) < Number(v.target);
    default:
      return true;
  }
}

function toValues(g: Goal | null): GoalValues {
  if (!g) return EMPTY_GOAL;
  return { name: g.name, target: String(g.target), deadline: g.deadline, saved: String(g.saved) };
}

function fromValues(v: GoalValues): Goal {
  return { name: v.name.trim(), target: Number(v.target), deadline: v.deadline, saved: Number(v.saved) || 0 };
}

type SetupDemo = { step: number; values: GoalValues };

function SetupFlow({
  initial,
  onDone,
  onCancel,
  demo,
}: {
  initial: Goal | null;
  onDone: (g: Goal) => void;
  onCancel?: () => void;
  demo?: SetupDemo;
}) {
  const [ownStep, setOwnStep] = useState(0);
  const [ownValues, setOwnValues] = useState<GoalValues>(() => toValues(initial));
  const [dir, setDir] = useState<1 | -1>(1);

  const step = demo?.step ?? ownStep;
  const values = demo?.values ?? ownValues;
  const valid = stepValid(step, values);
  const isFinish = step === STEP_COUNT;
  const set = (field: keyof GoalValues) => (v: string) => setOwnValues((prev) => ({ ...prev, [field]: v }));
  const pod = podName(values.name || "goal");

  const goTo = (s: number) => {
    setDir(s > step ? 1 : -1);
    setOwnStep(s);
  };
  const next = () => {
    if (demo || !valid) return;
    if (isFinish) return onDone(fromValues(values));
    goTo(step + 1);
  };
  const back = () => {
    if (demo) return;
    if (step === 0) return onCancel?.();
    goTo(step - 1);
  };

  const common = { readOnly: !!demo, autoFocus: !demo };
  const savedTooHigh = step === 3 && values.saved !== "" && Number(values.saved) >= Number(values.target);
  const deadlineDays = daysUntil(values.deadline);
  const finishPlan = isFinish ? plan(fromValues(values)) : null;

  return (
    <Card className="overflow-hidden">
      <div className="flex h-6 items-center justify-between">
        {step > 0 || onCancel ? (
          <button type="button" onClick={back} className="text-sm font-medium text-muted hover:text-forest">
            ← Back
          </button>
        ) : (
          <span />
        )}
        <ProgressDots step={step} />
      </div>

      <form
        className="mt-8"
        onSubmit={(e) => {
          e.preventDefault();
          next();
        }}
      >
        <div key={step} className={dir === 1 ? "slide-in-right" : "slide-in-left"}>
          {step === 0 && (
            <>
              <h2 className="text-[28px] font-semibold leading-tight tracking-tight">What are you saving for?</h2>
              <div className="mt-6">
                <input
                  {...common}
                  type="text"
                  autoComplete="off"
                  maxLength={40}
                  placeholder="My birthday"
                  aria-label="Goal name"
                  value={values.name}
                  onChange={(e) => set("name")(e.target.value)}
                  className={bigInputClass}
                />
              </div>
              <p className="mt-3 text-xs text-muted">Stored only on this device.</p>
            </>
          )}

          {step === 1 && (
            <>
              <h2 className="text-[28px] font-semibold leading-tight tracking-tight">How much do you need?</h2>
              <div className="mt-6">
                <MoneyInput {...common} placeholder="500" aria-label="Goal amount" value={values.target} onValue={set("target")} />
              </div>
            </>
          )}

          {step === 2 && (
            <>
              <h2 className="text-[28px] font-semibold leading-tight tracking-tight">By when?</h2>
              <div className="mt-6">
                <input
                  {...common}
                  type="date"
                  aria-label="Goal date"
                  min={isoInDays(1)}
                  value={values.deadline}
                  onChange={(e) => set("deadline")(e.target.value)}
                  className={`${bigInputClass} min-h-[68px] appearance-none`}
                />
              </div>
              <div className="mt-4 flex flex-wrap gap-2">
                {DATE_CHIPS.map((chip) => {
                  const iso = chip.iso();
                  const active = values.deadline === iso;
                  return (
                    <button
                      key={chip.label}
                      type="button"
                      disabled={!!demo}
                      onClick={() => set("deadline")(iso)}
                      className={`rounded-full border px-4 py-2 text-sm font-medium transition ${
                        active ? "border-forest bg-forest text-white" : "border-cream-dark bg-white text-ink hover:border-forest/40"
                      }`}
                    >
                      {chip.label}
                    </button>
                  );
                })}
              </div>
              <p className="mt-3 h-5 text-sm text-muted">
                {values.deadline &&
                  (deadlineDays >= 1
                    ? `${timeLeftLabel(values.deadline)} from today`
                    : "Pick a date after today")}
              </p>
            </>
          )}

          {step === 3 && (
            <>
              <h2 className="text-[28px] font-semibold leading-tight tracking-tight">How much have you saved so far?</h2>
              <div className="mt-6">
                <MoneyInput {...common} placeholder="0" aria-label="Saved so far" value={values.saved} onValue={set("saved")} />
              </div>
              <p className="mt-3 h-5 text-sm">
                {savedTooHigh ? (
                  <span className="text-amber-600">That already covers your {money.format(Number(values.target))} goal!</span>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      if (demo) return;
                      setOwnValues((prev) => ({ ...prev, saved: "0" }));
                      goTo(4);
                    }}
                    className="font-medium text-forest underline-offset-4 hover:underline"
                  >
                    Starting from $0
                  </button>
                )}
              </p>
            </>
          )}

          {isFinish && finishPlan && (
            <div className="text-center">
              <div className="animate-pop mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-forest-light text-3xl">🎯</div>
              <h2 className="mt-5 text-[28px] font-semibold leading-tight tracking-tight">
                Save <span className="text-forest">{money.format(finishPlan.weekly)}</span> a week to fill your {pod}
              </h2>
              <p className="mt-3 text-sm text-muted">
                {money.format(finishPlan.remaining)} to go · {plural(finishPlan.weeks, "week")}
              </p>
              <div className="mt-6 text-left">
                <GoalProgress goal={fromValues(values)} />
              </div>
            </div>
          )}
        </div>

        {/* key remounts the button so autoFocus fires on the finish screen (Enter = Start pausing) */}
        <PrimaryButton key={isFinish ? "finish" : "next"} type="submit" disabled={!valid} className="mt-8" autoFocus={isFinish && !demo}>
          {isFinish ? "Start pausing" : "Next"}
        </PrimaryButton>
      </form>
    </Card>
  );
}

/* ---------- Welcome ---------- */

const WELCOME_STEPS = [
  { icon: "🎯", label: "Set your goal" },
  { icon: "⏸️", label: "Pause before you buy" },
  { icon: "💚", label: "Keep what matters" },
];

function WelcomeCard({ onStart, onTryDemo, onWatchDemo }: { onStart: () => void; onTryDemo: () => void; onWatchDemo: () => void }) {
  return (
    <Card className="fade-up">
      <h1 className="text-[32px] font-semibold leading-[1.1] tracking-tight">Protect your savings goal from impulse buys.</h1>
      <p className="mt-4 text-[17px] leading-relaxed text-muted">Set a goal. Pause before you buy. See what it really costs.</p>

      <ol className="mt-8 flex items-start justify-between gap-1" aria-label="How it works">
        {WELCOME_STEPS.map((s, i) => (
          <li key={s.label} className="flex flex-1 items-start">
            <div className="flex flex-1 flex-col items-center text-center">
              <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-forest-light text-2xl" aria-hidden>
                {s.icon}
              </span>
              <span className="mt-2 text-xs font-medium leading-snug text-ink">{s.label}</span>
            </div>
            {i < WELCOME_STEPS.length - 1 && (
              <span className="mt-3.5 text-muted/60" aria-hidden>
                →
              </span>
            )}
          </li>
        ))}
      </ol>

      <PrimaryButton className="mt-8" onClick={onStart}>
        Get started
      </PrimaryButton>
      <div className="mt-3 grid grid-cols-2 gap-3">
        <button
          type="button"
          onClick={onTryDemo}
          className="whitespace-nowrap rounded-2xl border border-forest/20 bg-white px-2 py-3 text-sm font-semibold text-forest transition hover:bg-forest-light"
        >
          Try a demo
        </button>
        <button
          type="button"
          onClick={onWatchDemo}
          className="whitespace-nowrap rounded-2xl border border-forest/20 bg-white px-2 py-3 text-sm font-semibold text-forest transition hover:bg-forest-light"
        >
          ▶ See how it works
        </button>
      </div>
    </Card>
  );
}

/* ---------- Pause ---------- */

type PauseDemo = { name: string; price: string };

function PauseCard({
  goal,
  onPause,
  onEditGoal,
  demo,
}: {
  goal: Goal;
  onPause: (item: Item) => void;
  onEditGoal: () => void;
  demo?: PauseDemo;
}) {
  const [ownName, setName] = useState("");
  const [link, setLink] = useState("");
  const [ownPrice, setPrice] = useState("");
  const name = demo?.name ?? ownName;
  const price = demo?.price ?? ownPrice;
  const derivedName = name.trim() || nameFromLink(link.trim());
  const valid = derivedName && Number(price) > 0;

  return (
    <div className="space-y-4">
      <Card className="!p-5">
        <div className="flex items-center justify-between gap-4">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-forest/70">Your Pod</p>
          <button onClick={onEditGoal} className="shrink-0 whitespace-nowrap text-sm font-medium text-forest underline-offset-4 hover:underline">
            Edit Pod
          </button>
        </div>
        <div className="mt-2">
          <GoalProgress goal={goal} />
        </div>
      </Card>

      <Card>
        <h2 className="text-2xl font-semibold tracking-tight">What are you about to buy?</h2>
        <form
          className="mt-6 space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!valid || demo) return;
            onPause({ name: derivedName, price: Number(price), link: link.trim() });
          }}
        >
          <Field label="Item name" placeholder="Noise-cancelling headphones" readOnly={!!demo} value={name} onChange={(e) => setName(e.target.value)} />
          <Field label="Product link" hint="(optional)" type="url" placeholder="https://…" readOnly={!!demo} value={demo ? "" : link} onChange={(e) => setLink(e.target.value)} />
          <Field label="Price" type="text" inputMode="decimal" pattern="[0-9]*[.]?[0-9]*" autoComplete="off" placeholder="120" readOnly={!!demo} value={price} onChange={(e) => setPrice(cleanMoney(e.target.value))} />
          <PrimaryButton type="submit" disabled={!valid}>
            Pause &amp; think
          </PrimaryButton>
        </form>
      </Card>
    </div>
  );
}

/* ---------- Result ---------- */

function ResultCard({
  goal,
  item,
  impact,
  coach,
  coachLoading,
  onSave,
  onBuy,
  onBack,
  highlight,
}: {
  goal: Goal;
  item: Item;
  impact: ItemImpact;
  coach: string;
  coachLoading: boolean;
  onSave: () => void;
  onBuy: () => void;
  onBack: () => void;
  highlight?: "alert" | "save";
}) {
  const [confirm, setConfirm] = useState("");
  const unlocked = confirm.trim() === CONFIRM_PHRASE;
  const pod = podName(goal.name);
  const alertRef = useRef<HTMLDivElement>(null);
  const saveRef = useRef<HTMLDivElement>(null);
  const glow = "rounded-2xl ring-4 ring-amber-300 ring-offset-4 ring-offset-white demo-glow";
  const pct = impact.percentOfLeft;
  const pctColor = pct === null ? "text-forest" : pct >= 100 ? "text-red-600" : impact.atRisk ? "text-amber-600" : "text-forest";
  const barColor = pct === null ? "bg-forest" : pct >= 100 ? "bg-red-500" : impact.atRisk ? "bg-amber-500" : "bg-forest";

  useEffect(() => {
    const el = highlight === "alert" ? alertRef.current : highlight === "save" ? saveRef.current : null;
    el?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [highlight]);

  return (
    <Card>
      <button onClick={onBack} className="text-sm font-medium text-muted hover:text-forest">
        ← Back
      </button>

      <div className="mt-4">
        <p className="text-sm text-muted">{item.name}</p>
        <p className="text-5xl font-semibold tracking-tight tabular-nums">{money.format(item.price)}</p>
      </div>

      <div className="mt-6">
        {pct === null ? (
          <p className="text-[15px] text-forest">🎉 Your {pod} is already full. This would come out of it.</p>
        ) : (
          <>
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-sm text-muted">of what&apos;s left in your {pod}</span>
              <span className={`text-4xl font-semibold tabular-nums ${pctColor}`}>{formatPercent(pct)}</span>
            </div>
            <div className="mt-3 h-3 w-full overflow-hidden rounded-full bg-cream-dark">
              <div className={`h-full rounded-full transition-all duration-700 ${barColor}`} style={{ width: `${Math.min(pct, 100)}%` }} />
            </div>
            <p className="mt-2 text-xs text-muted">{money.format(impact.remaining)} still to save</p>
          </>
        )}
        {impact.atRisk && (
          <div ref={alertRef} className={`mt-3 transition-all ${highlight === "alert" ? `${glow} bg-amber-50 px-3 py-2` : ""}`}>
            <p className="text-sm font-medium text-amber-600">⚠️ This puts your {pod} at risk</p>
          </div>
        )}
      </div>

      <div className="mt-6 space-y-3 rounded-2xl bg-cream/70 p-5">
        <p className="text-[15px] leading-snug text-ink">
          You&apos;d need to save{" "}
          <span className="text-2xl font-semibold tabular-nums text-forest">{money.format(impact.weeklyAfter)}/week</span>
          {impact.weekly > 0 && (
            <>
              {" "}instead of <span className="font-semibold tabular-nums">{money.format(impact.weekly)}</span>
            </>
          )}
        </p>
        {impact.slipWeeks !== null && (
          <p className="text-[15px] text-ink">
            Or your goal slips <span className="font-semibold tabular-nums text-forest">{plural(impact.slipWeeks, "week")}</span>
          </p>
        )}
      </div>

      <div className="mt-6 flex gap-3 rounded-2xl border border-forest/15 p-4">
        <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-forest text-sm text-white" aria-hidden>
          ✦
        </span>
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-forest/70">Pause coach</p>
          {coachLoading ? (
            <div className="mt-2 space-y-2">
              <div className="h-3 w-full animate-pulse rounded bg-cream-dark" />
              <div className="h-3 w-2/3 animate-pulse rounded bg-cream-dark" />
            </div>
          ) : (
            <p className="mt-1 text-[15px] leading-relaxed text-ink">{coach}</p>
          )}
        </div>
      </div>

      <div className="mt-8 space-y-4">
        <div ref={saveRef} className={highlight === "save" ? glow : ""}>
          <PrimaryButton onClick={onSave}>Save it instead</PrimaryButton>
        </div>

        <div className="rounded-2xl border border-cream-dark p-4">
          <label className="block text-sm text-muted">
            To buy anyway, type <span className="font-semibold text-ink">“{CONFIRM_PHRASE}”</span>
            <input
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              placeholder="Type it here…"
              autoComplete="off"
              className="mt-2 w-full rounded-xl border border-cream-dark bg-white px-4 py-2.5 text-base text-ink outline-none focus:border-forest"
            />
          </label>
          <button
            onClick={onBuy}
            disabled={!unlocked}
            className="mt-3 w-full rounded-xl border border-ink/15 px-5 py-3 text-sm font-semibold text-ink transition hover:bg-cream disabled:cursor-not-allowed disabled:opacity-35"
          >
            {unlocked ? "Buy anyway" : "🔒 Buy anyway"}
          </button>
        </div>
      </div>
    </Card>
  );
}

function SecondaryButton(props: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      {...props}
      className={`w-full rounded-2xl border border-forest/25 bg-white px-5 py-3.5 text-base font-semibold text-forest transition hover:bg-forest-light active:scale-[0.99] ${props.className ?? ""}`}
    />
  );
}

function CelebrationCard({
  goal,
  amount,
  total,
  onNext,
  onViewPod,
}: {
  goal: Goal;
  amount: number;
  total: number;
  onNext: () => void;
  onViewPod: () => void;
}) {
  // Start the bar at the old value, then animate it up to the new one.
  const [shownSaved, setShownSaved] = useState(Math.max(goal.saved - amount, 0));
  useEffect(() => {
    const t = setTimeout(() => setShownSaved(goal.saved), 350);
    return () => clearTimeout(t);
  }, [goal.saved]);
  const { weekly, remaining } = plan(goal);

  return (
    <Card className="relative overflow-hidden text-center">
      <Confetti />
      <div className="animate-pop mx-auto flex h-20 w-20 items-center justify-center rounded-full bg-forest text-4xl text-white">✓</div>
      <h2 className="mt-5 text-2xl font-semibold tracking-tight">Nice pause.</h2>
      <p className="mt-1 text-muted">
        {money.format(amount)} saved into your {podName(goal.name)}.
      </p>

      <div className="mt-6 rounded-2xl border border-cream-dark p-4 text-left">
        <GoalProgress goal={goal} saved={shownSaved} />
        {remaining > 0 && (
          <p className="mt-3 text-sm text-forest">
            New weekly target: <span className="font-semibold tabular-nums">{money.format(weekly)}/week</span>
          </p>
        )}
      </div>

      <div className="mt-4 rounded-2xl bg-forest-light p-5">
        <p className="text-sm text-forest/80">Money protected with Pause</p>
        <p className="mt-1 text-5xl font-semibold tabular-nums text-forest">{money.format(total)}</p>
      </div>
      <PrimaryButton className="mt-6" onClick={onNext}>
        Pause another
      </PrimaryButton>
      <SecondaryButton className="mt-3" onClick={onViewPod}>
        View my Pod
      </SecondaryButton>

      <a
        href="https://wyroe.com"
        target="_blank"
        rel="noopener noreferrer"
        className="mt-4 flex items-center gap-3 rounded-2xl border border-dashed border-forest/25 p-4 text-left transition hover:bg-forest-light/50"
      >
        <span className="text-2xl" aria-hidden>🫙</span>
        <span className="flex-1 text-sm leading-snug text-ink">
          Want Pods for Bills and Spending too?{" "}
          <span className="font-semibold text-forest whitespace-nowrap">Join the Wyroe beta →</span>
        </span>
      </a>
    </Card>
  );
}

function BoughtCard({ goal, item, onNext, onViewPod }: { goal: Goal; item: Item; onNext: () => void; onViewPod: () => void }) {
  const { weekly, remaining } = plan(goal);
  return (
    <Card className="text-center">
      <h2 className="text-2xl font-semibold tracking-tight">Enjoy it, mindfully.</h2>
      <p className="mt-2 text-muted">
        {item.name} for {money.format(item.price)}. Your {podName(goal.name)} is still here when you&apos;re ready.
      </p>
      <div className="mt-6 rounded-2xl border border-cream-dark p-4 text-left">
        <GoalProgress goal={goal} />
        {remaining > 0 && (
          <p className="mt-3 text-sm text-forest">
            Stay on track: save <span className="font-semibold tabular-nums">{money.format(weekly)}/week</span>
          </p>
        )}
      </div>
      {item.link && (
        <a href={item.link} target="_blank" rel="noopener noreferrer" className="mt-4 inline-block text-sm font-medium text-forest underline underline-offset-4">
          Open product link
        </a>
      )}
      <PrimaryButton className="mt-6" onClick={onNext}>
        Done
      </PrimaryButton>
      <SecondaryButton className="mt-3" onClick={onViewPod}>
        View my Pod
      </SecondaryButton>
    </Card>
  );
}

/* ---------- My Pod ---------- */

function MyPodCard({
  goal,
  history,
  protectedTotal,
  onBack,
}: {
  goal: Goal;
  history: HistoryEntry[];
  protectedTotal: number;
  onBack: () => void;
}) {
  const items = sortHistory(history);
  const savedCount = items.filter((h) => h.decision === "saved").length;
  const boughtCount = items.length - savedCount;

  return (
    <div className="space-y-4">
      <Card>
        <button onClick={onBack} className="text-sm font-medium text-muted hover:text-forest">
          ← Back
        </button>
        <div className="mt-4 flex items-center gap-3">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-forest-light text-2xl" aria-hidden>
            {podName(goal.name).split(" ").pop()}
          </span>
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-forest/70">My Pod</p>
            <h1 className="truncate text-2xl font-semibold tracking-tight">{podName(goal.name, false)}</h1>
          </div>
        </div>
        <div className="mt-5">
          <GoalProgress goal={goal} daysMode />
        </div>
        <div className="mt-5 rounded-2xl bg-forest-light p-4">
          <p className="text-sm text-forest/80">Protected by Pause</p>
          <p className="mt-0.5 text-4xl font-semibold tabular-nums text-forest">{money.format(protectedTotal)}</p>
        </div>
      </Card>

      <Card>
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="text-xl font-semibold tracking-tight">Paused items</h2>
          {items.length > 0 && (
            <p className="shrink-0 text-xs text-muted">
              {savedCount} saved · {boughtCount} bought
            </p>
          )}
        </div>

        {items.length === 0 ? (
          <p className="mt-4 text-[15px] leading-relaxed text-muted">
            No pauses yet. Next time you&apos;re tempted, pause first. Every item you pause shows up here.
          </p>
        ) : (
          <ul className="mt-4 divide-y divide-cream-dark">
            {items.map((h) => (
              <li key={h.id} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium text-ink">{h.name}</p>
                  <p className="text-xs text-muted">{formatDate(h.date)}</p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="font-semibold tabular-nums text-ink">{money.format(h.price)}</p>
                  <span
                    className={`mt-0.5 inline-block rounded-full px-2 py-0.5 text-xs font-semibold ${
                      h.decision === "saved" ? "bg-forest-light text-forest" : "bg-cream-dark text-ink"
                    }`}
                  >
                    {h.decision === "saved" ? "✅ Saved" : "🛍 Bought"}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

/* ---------- Demo ---------- */

const demoGoal = (): Goal => ({ name: "My birthday", target: 500, deadline: isoInDays(42), saved: 150 });
const DEMO_ITEM: Item = { name: "AirPods", price: 120, link: "" };

/** Sample pause history: 2 saved ($105 protected, part of the $150 already saved), 1 bought. Newest first. */
function demoHistory(): HistoryEntry[] {
  const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();
  return [
    { id: "demo-1", name: "Iced latte + croissant", price: 9, date: daysAgo(2), decision: "bought" },
    { id: "demo-2", name: "Sneakers", price: 60, date: daysAgo(4), decision: "saved" },
    { id: "demo-3", name: "Concert ticket", price: 45, date: daysAgo(9), decision: "saved" },
  ];
}
const DEMO_PROTECTED = 105;

type DemoState = {
  screen: "setup" | "pause" | "result" | "pod";
  step: number;
  values: GoalValues;
  itemName: string;
  itemPrice: string;
  highlight?: "alert" | "save";
  caption: string;
};

const DEMO_START: DemoState = {
  screen: "setup",
  step: 0,
  values: EMPTY_GOAL,
  itemName: "",
  itemPrice: "",
  caption: "Start with what you're saving for",
};

/** Builds the scripted timeline: [time in ms, state update]. */
function buildDemoScript(): { events: [number, (s: DemoState) => DemoState][]; total: number } {
  const events: [number, (s: DemoState) => DemoState][] = [];
  let t = 500;
  const at = (dt: number, fn: (s: DemoState) => DemoState) => {
    t += dt;
    events.push([t, fn]);
  };
  const typeGoal = (field: keyof GoalValues, text: string) => {
    for (let i = 1; i <= text.length; i++) at(80, (s) => ({ ...s, values: { ...s.values, [field]: text.slice(0, i) } }));
  };
  const typeItem = (field: "itemName" | "itemPrice", text: string) => {
    for (let i = 1; i <= text.length; i++) at(80, (s) => ({ ...s, [field]: text.slice(0, i) }));
  };
  const g = demoGoal();

  typeGoal("name", g.name);
  at(650, (s) => ({ ...s, step: 1, caption: "…how much you need" }));
  typeGoal("target", "500");
  at(650, (s) => ({ ...s, step: 2, caption: "…and by when: 6 weeks out" }));
  at(600, (s) => ({ ...s, values: { ...s.values, deadline: g.deadline } }));
  at(800, (s) => ({ ...s, step: 3, caption: "…and what you've saved so far" }));
  typeGoal("saved", "150");
  at(650, (s) => ({ ...s, step: 4, caption: "Pause turns it into a weekly target" }));
  at(1500, (s) => ({ ...s, screen: "pause", caption: "Tempted? Pause first." }));
  typeItem("itemName", DEMO_ITEM.name);
  at(150, (s) => s);
  typeItem("itemPrice", "120");
  at(700, (s) => ({ ...s, screen: "result", caption: "See what it really costs your Pod" }));
  at(2000, (s) => ({ ...s, highlight: "alert", caption: "Heads up: this puts your Birthday Pod at risk" }));
  at(2200, (s) => ({ ...s, highlight: "save", caption: "Tap “Save it instead” to protect your Pod" }));
  at(2300, (s) => ({ ...s, screen: "pod", caption: "My Pod keeps every pause: what you saved, and what you bought" }));
  t += 3400;
  return { events, total: t };
}

function DemoWalkthrough({ onExit }: { onExit: () => void }) {
  const [state, setState] = useState<DemoState>(DEMO_START);
  const [{ events, total }] = useState(buildDemoScript);
  const [goal] = useState(demoGoal);
  const [history] = useState(demoHistory);

  useEffect(() => {
    const timers = events.map(([ms, fn]) => setTimeout(() => setState(fn), ms));
    timers.push(setTimeout(onExit, total));
    return () => timers.forEach(clearTimeout);
  }, [events, total, onExit]);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, [state.screen]);

  const noop = () => {};

  return (
    <>
      <div className="pointer-events-none select-none" aria-hidden>
        {state.screen === "setup" && <SetupFlow initial={null} onDone={noop} demo={{ step: state.step, values: state.values }} />}
        {state.screen === "pause" && (
          <PauseCard goal={goal} onPause={noop} onEditGoal={noop} demo={{ name: state.itemName, price: state.itemPrice }} />
        )}
        {state.screen === "result" && (
          <ResultCard
            goal={goal}
            item={DEMO_ITEM}
            impact={itemImpact(goal, DEMO_ITEM.price)}
            coach={fallbackCoachLine(goal.name)}
            coachLoading={false}
            onSave={noop}
            onBuy={noop}
            onBack={noop}
            highlight={state.highlight}
          />
        )}
        {state.screen === "pod" && (
          <MyPodCard goal={goal} history={history} protectedTotal={DEMO_PROTECTED} onBack={noop} />
        )}
      </div>

      <div className="fixed inset-x-0 bottom-0 z-50 px-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <div className="mx-auto max-w-md overflow-hidden rounded-2xl bg-ink/90 text-white shadow-2xl backdrop-blur">
          <div className="h-1 bg-white/15">
            <div className="demo-progress h-full bg-amber-300" style={{ animationDuration: `${total}ms` }} />
          </div>
          <div className="flex items-center gap-3 px-4 py-3">
            <span className="rounded-full bg-white/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider">Demo</span>
            <p key={state.caption} className="caption-in flex-1 text-sm leading-snug" aria-live="polite">
              {state.caption}
            </p>
            <button onClick={onExit} className="shrink-0 rounded-full bg-white px-3.5 py-1.5 text-sm font-semibold text-ink hover:bg-cream">
              Skip
            </button>
          </div>
        </div>
      </div>
    </>
  );
}

/* ---------- App ---------- */

type View = "welcome" | "setup" | "pause" | "result" | "saved" | "bought" | "demo" | "pod";

export default function PauseApp() {
  const [goal, setGoal] = useState<Goal | null>(() => loadGoal());
  const [protectedTotal, setProtectedTotal] = useState<number>(() => loadProtected());
  const [history, setHistory] = useState<HistoryEntry[]>(() => loadHistory());
  const [view, setView] = useState<View>(() => (loadGoal() ? "pause" : "welcome"));
  const [item, setItem] = useState<Item | null>(null);
  const [coach, setCoach] = useState("");
  const [coachLoading, setCoachLoading] = useState(false);

  const persistGoal = (g: Goal) => {
    setGoal(g);
    localStorage.setItem(GOAL_KEY, JSON.stringify(g));
  };

  const persistHistory = (list: HistoryEntry[]) => {
    setHistory(list);
    localStorage.setItem(HISTORY_KEY, JSON.stringify(list));
  };

  const persistProtected = (n: number) => {
    setProtectedTotal(n);
    localStorage.setItem(PROTECTED_KEY, String(n));
  };

  const recordPause = (it: Item, decision: Decision) => {
    persistHistory([
      ...history,
      { id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, name: it.name, price: it.price, date: new Date().toISOString(), decision },
    ]);
  };

  const handlePause = async (it: Item) => {
    if (!goal) return;
    setItem(it);
    setView("result");
    setCoachLoading(true);
    const impact = itemImpact(goal, it.price);
    try {
      const res = await fetch("/api/coach", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          itemName: it.name,
          price: it.price,
          goalName: goal.name,
          target: goal.target,
          saved: goal.saved,
          weeksLeft: weeksUntil(goal.deadline),
          weeklyNow: impact.weekly,
          weeklyAfter: impact.weeklyAfter,
          slipWeeks: impact.slipWeeks,
          percentOfLeft: impact.percentOfLeft,
        }),
      });
      const data = await res.json();
      setCoach(data.line || fallbackCoachLine(goal.name));
    } catch {
      setCoach(fallbackCoachLine(goal.name));
    } finally {
      setCoachLoading(false);
    }
  };

  const exitDemo = useCallback(() => {
    setView("welcome");
    window.scrollTo({ top: 0 });
  }, []);

  const handleSave = () => {
    if (!item || !goal) return;
    persistProtected(protectedTotal + item.price);
    persistGoal({ ...goal, saved: goal.saved + item.price });
    recordPause(item, "saved");
    setView("saved");
  };

  const handleBuy = () => {
    if (!item) return;
    recordPause(item, "bought");
    setView("bought");
  };

  // The "My Pod" header link shows once there's a goal, outside onboarding and the walkthrough.
  const showPodNav = !!goal && view !== "demo" && view !== "pod" && view !== "welcome";

  return (
    <div className="mx-auto flex min-h-full w-full max-w-md flex-col px-5 pb-10 pt-8 sm:pt-14">
      <header className="mb-6 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-forest text-white">
            <svg width="14" height="14" viewBox="0 0 14 14" fill="currentColor" aria-hidden>
              <rect x="2" y="1" width="3.5" height="12" rx="1.2" />
              <rect x="8.5" y="1" width="3.5" height="12" rx="1.2" />
            </svg>
          </span>
          <div className="leading-tight">
            <p className="text-lg font-semibold tracking-tight">Wyroe Pause</p>
            {!(showPodNav && protectedTotal > 0) && <p className="text-xs text-muted">Save for what matters</p>}
          </div>
        </div>
        {showPodNav && (
          <div className="flex items-center gap-3">
            {protectedTotal > 0 && (
              <div className="text-right leading-tight">
                <p className="whitespace-nowrap text-[11px] text-muted">Protected</p>
                <p className="whitespace-nowrap font-semibold tabular-nums text-forest">{money.format(protectedTotal)}</p>
              </div>
            )}
            <button
              onClick={() => setView("pod")}
              className="shrink-0 whitespace-nowrap rounded-full border border-forest/25 bg-white px-3.5 py-2 text-sm font-semibold text-forest transition hover:bg-forest-light"
            >
              My Pod
            </button>
          </div>
        )}
      </header>

      <main className="flex-1">
        {view === "welcome" && (
          <WelcomeCard
            onStart={() => setView("setup")}
            onTryDemo={() => {
              persistGoal(demoGoal());
              persistProtected(DEMO_PROTECTED);
              persistHistory(demoHistory());
              setView("pause");
            }}
            onWatchDemo={() => setView("demo")}
          />
        )}
        {view === "setup" && (
          <SetupFlow
            initial={goal}
            onDone={(g) => {
              persistGoal(g);
              setView("pause");
            }}
            onCancel={() => setView(goal ? "pause" : "welcome")}
          />
        )}
        {view === "demo" && <DemoWalkthrough onExit={exitDemo} />}
        {view === "pause" && goal && <PauseCard goal={goal} onPause={handlePause} onEditGoal={() => setView("setup")} />}
        {view === "result" && goal && item && (
          <ResultCard
            goal={goal}
            item={item}
            impact={itemImpact(goal, item.price)}
            coach={coach}
            coachLoading={coachLoading}
            onSave={handleSave}
            onBuy={handleBuy}
            onBack={() => setView("pause")}
          />
        )}
        {view === "saved" && goal && item && (
          <CelebrationCard goal={goal} amount={item.price} total={protectedTotal} onNext={() => setView("pause")} onViewPod={() => setView("pod")} />
        )}
        {view === "bought" && goal && item && (
          <BoughtCard goal={goal} item={item} onNext={() => setView("pause")} onViewPod={() => setView("pod")} />
        )}
        {view === "pod" && goal && (
          <MyPodCard goal={goal} history={history} protectedTotal={protectedTotal} onBack={() => setView("pause")} />
        )}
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
