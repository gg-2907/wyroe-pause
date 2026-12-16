"use client";

import { useCallback, useEffect, useRef, useState } from "react";

type Setup = {
  limit: number;
  spent: number;
  goalName: string;
  goalAmount: number;
  savingsRate: number; // per month
};

type Item = { name: string; price: number; link: string };

type Analysis = {
  pod: "Spending" | "Savings";
  remaining: number;
  percentAfter: number;
  daysOfSavings: number | null;
};

const SETUP_KEY = "wyroe-pause:setup";
const SAVED_KEY = "wyroe-pause:saved";
const CONFIRM_PHRASE = "I still want this";

const moneyCents = new Intl.NumberFormat(undefined, { style: "currency", currency: "USD" });
const moneyWhole = new Intl.NumberFormat(undefined, { style: "currency", currency: "USD", maximumFractionDigits: 0 });
// Whole amounts drop the ".00" ($3,000), others keep cents ($12.50).
const money = {
  format: (n: number) => (Number.isInteger(Math.round(n * 100) / 100) ? moneyWhole : moneyCents).format(n),
};

function loadSetup(): Setup | null {
  try {
    const raw = localStorage.getItem(SETUP_KEY);
    return raw ? (JSON.parse(raw) as Setup) : null;
  } catch {
    return null;
  }
}

function loadSaved(): number {
  return Number(localStorage.getItem(SAVED_KEY)) || 0;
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

function analyze(setup: Setup, price: number): Analysis {
  const remaining = Math.max(setup.limit - setup.spent, 0);
  const pod = price > remaining ? "Savings" : "Spending";
  const percentAfter = setup.limit > 0 ? ((setup.spent + price) / setup.limit) * 100 : 100;
  const daily = setup.savingsRate / 30;
  const daysOfSavings = daily > 0 ? price / daily : null;
  return { pod, remaining, percentAfter, daysOfSavings };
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

function ProgressBar({ percent, label = "Spending limit used after this" }: { percent: number; label?: string }) {
  const color = percent >= 100 ? "bg-red-500" : percent >= 80 ? "bg-amber-500" : "bg-forest";
  const text = percent >= 100 ? "text-red-600" : percent >= 80 ? "text-amber-600" : "text-forest";
  return (
    <div>
      <div className="flex items-baseline justify-between">
        <span className="text-sm text-muted">{label}</span>
        <span className={`text-3xl font-semibold tabular-nums ${text}`}>{Math.round(percent)}%</span>
      </div>
      <div className="mt-3 h-3 w-full overflow-hidden rounded-full bg-cream-dark">
        <div
          className={`h-full rounded-full transition-all duration-700 ${color}`}
          style={{ width: `${Math.min(percent, 100)}%` }}
        />
      </div>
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

/* ---------- Screens ---------- */

type SetupValues = { limit: string; spent: string; goalName: string; goalAmount: string; rate: string };

const EMPTY_SETUP: SetupValues = { limit: "", spent: "", goalName: "", goalAmount: "", rate: "" };

const STEP_COUNT = 4;

function stepValid(step: number, v: SetupValues): boolean {
  switch (step) {
    case 0:
      return Number(v.limit) > 0;
    case 1:
      return v.spent !== "" && Number(v.spent) >= 0;
    case 2:
      return v.goalName.trim().length > 0 && Number(v.goalAmount) > 0;
    default:
      return Number(v.rate) > 0;
  }
}

function toValues(s: Setup | null): SetupValues {
  if (!s) return EMPTY_SETUP;
  return {
    limit: String(s.limit),
    spent: String(s.spent),
    goalName: s.goalName,
    goalAmount: String(s.goalAmount),
    rate: String(s.savingsRate),
  };
}

function fromValues(v: SetupValues): Setup {
  return {
    limit: Number(v.limit),
    spent: Number(v.spent),
    goalName: v.goalName.trim(),
    goalAmount: Number(v.goalAmount),
    savingsRate: Number(v.rate),
  };
}

/** Keeps only digits and a single decimal point (max 2 decimals). */
function cleanMoney(raw: string): string {
  let s = raw.replace(/[^\d.]/g, "");
  const dot = s.indexOf(".");
  if (dot !== -1) s = s.slice(0, dot + 1) + s.slice(dot + 1).replace(/\./g, "").slice(0, 2);
  return s.slice(0, 10);
}

function MoneyInput({
  value,
  onValue,
  ...props
}: { value: string; onValue: (v: string) => void; ref?: React.Ref<HTMLInputElement> } & Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "onChange">) {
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

function BigTextInput(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      {...props}
      type="text"
      autoComplete="off"
      className="w-full rounded-2xl border-2 border-cream-dark bg-cream/60 px-5 py-4 text-2xl font-semibold text-ink outline-none transition placeholder:text-muted/40 focus:border-forest focus:bg-white focus:ring-4 focus:ring-forest/10"
    />
  );
}

function ProgressDots({ step }: { step: number }) {
  return (
    <div className="flex items-center gap-2" aria-label={`Step ${step + 1} of ${STEP_COUNT}`}>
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

type SetupDemo = { step: number; values: SetupValues };

function SetupFlow({
  initial,
  onDone,
  onCancel,
  onTryDemo,
  onWatchDemo,
  demo,
}: {
  initial: Setup | null;
  onDone: (s: Setup) => void;
  onCancel?: () => void;
  onTryDemo?: () => void;
  onWatchDemo?: () => void;
  demo?: SetupDemo;
}) {
  const [ownStep, setOwnStep] = useState(0);
  const [ownValues, setOwnValues] = useState<SetupValues>(() => toValues(initial));
  const [dir, setDir] = useState<1 | -1>(1);
  const costRef = useRef<HTMLInputElement>(null);

  const step = demo?.step ?? ownStep;
  const values = demo?.values ?? ownValues;
  const valid = stepValid(step, values);
  const isLast = step === STEP_COUNT - 1;
  const set = (field: keyof SetupValues) => (v: string) => setOwnValues((prev) => ({ ...prev, [field]: v }));

  const next = () => {
    if (demo || !valid) return;
    if (isLast) return onDone(fromValues(values));
    setDir(1);
    setOwnStep(step + 1);
  };
  const back = () => {
    if (demo) return;
    if (step === 0) return onCancel?.();
    setDir(-1);
    setOwnStep(step - 1);
  };

  const common = { readOnly: !!demo, autoFocus: !demo };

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
              <h2 className="text-[28px] font-semibold leading-tight tracking-tight">What&apos;s your monthly spending limit?</h2>
              <div className="mt-6">
                <MoneyInput {...common} placeholder="1,500" aria-label="Monthly spending limit" value={values.limit} onValue={set("limit")} />
              </div>
              <p className="mt-3 text-xs text-muted">Stored only on this device.</p>
            </>
          )}
          {step === 1 && (
            <>
              <h2 className="text-[28px] font-semibold leading-tight tracking-tight">How much have you spent so far this month?</h2>
              <div className="mt-6">
                <MoneyInput {...common} placeholder="0" aria-label="Spent so far this month" value={values.spent} onValue={set("spent")} />
              </div>
            </>
          )}
          {step === 2 && (
            <>
              <h2 className="text-[28px] font-semibold leading-tight tracking-tight">What are you saving for?</h2>
              <div className="mt-6">
                <BigTextInput
                  {...common}
                  placeholder="Japan trip"
                  aria-label="Savings goal name"
                  value={values.goalName}
                  maxLength={40}
                  onChange={(e) => set("goalName")(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !(Number(values.goalAmount) > 0)) {
                      e.preventDefault();
                      costRef.current?.focus();
                    }
                  }}
                />
              </div>
              <h3 className="mt-6 text-xl font-semibold tracking-tight">How much does it cost?</h3>
              <div className="mt-3">
                <MoneyInput ref={costRef} readOnly={!!demo} placeholder="3,000" aria-label="Goal cost" value={values.goalAmount} onValue={set("goalAmount")} />
              </div>
            </>
          )}
          {step === 3 && (
            <>
              <h2 className="text-[28px] font-semibold leading-tight tracking-tight">How much do you save each month?</h2>
              <div className="mt-6">
                <MoneyInput {...common} placeholder="300" aria-label="Monthly savings" value={values.rate} onValue={set("rate")} />
              </div>
            </>
          )}
        </div>

        <PrimaryButton type="submit" disabled={!valid} className="mt-8">
          {isLast ? "Start pausing" : "Next"}
        </PrimaryButton>
      </form>

      {step === 0 && !demo && (onTryDemo || onWatchDemo) && (
        <div className="mt-5 flex items-center justify-center gap-5 text-sm font-medium">
          {onTryDemo && (
            <button type="button" onClick={onTryDemo} className="text-forest underline-offset-4 hover:underline">
              Try a demo
            </button>
          )}
          {onWatchDemo && (
            <button type="button" onClick={onWatchDemo} className="text-forest underline-offset-4 hover:underline">
              ▶ See how it works
            </button>
          )}
        </div>
      )}
    </Card>
  );
}

type PauseDemo = { name: string; price: string };

function PauseCard({
  setup,
  onPause,
  onEditSetup,
  demo,
}: {
  setup: Setup;
  onPause: (item: Item) => void;
  onEditSetup: () => void;
  demo?: PauseDemo;
}) {
  const [ownName, setName] = useState("");
  const [link, setLink] = useState("");
  const [ownPrice, setPrice] = useState("");
  const name = demo?.name ?? ownName;
  const price = demo?.price ?? ownPrice;
  const remaining = Math.max(setup.limit - setup.spent, 0);
  const derivedName = name.trim() || nameFromLink(link.trim());
  const valid = derivedName && Number(price) > 0;

  return (
    <Card>
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-forest/70">Step 2 · Pause</p>
          <h2 className="mt-2 text-2xl font-semibold tracking-tight">What are you about to buy?</h2>
        </div>
        <button onClick={onEditSetup} className="shrink-0 whitespace-nowrap text-sm font-medium text-forest underline-offset-4 hover:underline">
          Edit setup
        </button>
      </div>

      <div className="mt-5 rounded-2xl bg-cream/70 px-4 py-3">
        <p className="text-xs text-muted">Left in your Spending pod</p>
        <p className="text-3xl font-semibold tabular-nums text-forest">{money.format(remaining)}</p>
      </div>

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
        <Field label="Price" type="text" inputMode="decimal" pattern="[0-9]*[.]?[0-9]*" autoComplete="off" placeholder="249" readOnly={!!demo} value={price} onChange={(e) => setPrice(cleanMoney(e.target.value))} />
        <PrimaryButton type="submit" disabled={!valid}>
          Pause &amp; think
        </PrimaryButton>
      </form>
    </Card>
  );
}

function ResultCard({
  setup,
  item,
  analysis,
  coach,
  coachLoading,
  onSave,
  onBuy,
  onBack,
  highlight,
}: {
  setup: Setup;
  item: Item;
  analysis: Analysis;
  coach: string;
  coachLoading: boolean;
  onSave: () => void;
  onBuy: () => void;
  onBack: () => void;
  highlight?: "alert" | "save";
}) {
  const [confirm, setConfirm] = useState("");
  const unlocked = confirm.trim() === CONFIRM_PHRASE;
  const fromSavings = analysis.pod === "Savings";
  const alertRef = useRef<HTMLDivElement>(null);
  const saveRef = useRef<HTMLDivElement>(null);
  const glow = "rounded-2xl ring-4 ring-amber-300 ring-offset-4 ring-offset-white demo-glow";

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

      <div
        className={`mt-6 flex items-center gap-3 rounded-2xl px-4 py-3 ${
          fromSavings ? "bg-red-50 text-red-700" : "bg-forest-light text-forest"
        }`}
      >
        <span className="text-xl" aria-hidden>{fromSavings ? "⚠︎" : "●"}</span>
        <div>
          <p className="text-xs uppercase tracking-wider opacity-70">Comes from</p>
          <p className="font-semibold">
            {analysis.pod} Pod
            {fromSavings && (
              <span className="font-normal"> · exceeds the {money.format(analysis.remaining)} left to spend</span>
            )}
          </p>
        </div>
      </div>

      <div className="mt-6">
        <ProgressBar percent={analysis.percentAfter} />
        {analysis.percentAfter >= 80 && (
          <div ref={alertRef} className={`mt-3 transition-all ${highlight === "alert" ? `${glow} bg-amber-50 px-3 py-2` : ""}`}>
            {analysis.percentAfter >= 100 ? (
              <p className="text-sm font-medium text-red-600">🚫 This goes over your limit</p>
            ) : (
              <p className="text-sm font-medium text-amber-600">⚠️ This puts you past your 80% alert</p>
            )}
          </div>
        )}
      </div>

      <div className="mt-6 rounded-2xl bg-cream/70 p-5">
        <p className="text-sm text-muted">This costs</p>
        <p className="mt-1 text-4xl font-semibold tabular-nums text-forest">
          {analysis.daysOfSavings === null ? "-" : analysis.daysOfSavings < 10 ? analysis.daysOfSavings.toFixed(1) : Math.round(analysis.daysOfSavings)}{" "}
          <span className="text-xl font-medium">days</span>
        </p>
        <p className="text-sm text-muted">of your {setup.goalName} savings</p>
        {setup.goalAmount > 0 && (
          <p className="mt-2 text-sm font-medium text-forest">
            = {formatPercent((item.price / setup.goalAmount) * 100)} of your {money.format(setup.goalAmount)} {setup.goalName} goal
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

function CelebrationCard({ amount, total, onNext }: { amount: number; total: number; onNext: () => void }) {
  return (
    <Card className="relative overflow-hidden text-center">
      <Confetti />
      <div className="animate-pop mx-auto flex h-20 w-20 items-center justify-center rounded-full bg-forest text-4xl text-white">
        ✓
      </div>
      <h2 className="mt-5 text-2xl font-semibold tracking-tight">Nice pause.</h2>
      <p className="mt-1 text-muted">You kept {money.format(amount)} in your pocket.</p>
      <div className="mt-6 rounded-2xl bg-forest-light p-5">
        <p className="text-sm text-forest/80">Money saved with Pause</p>
        <p className="mt-1 text-5xl font-semibold tabular-nums text-forest">{money.format(total)}</p>
      </div>
      <PrimaryButton className="mt-6" onClick={onNext}>
        Pause another
      </PrimaryButton>
    </Card>
  );
}

function BoughtCard({ item, setup, onNext }: { item: Item; setup: Setup; onNext: () => void }) {
  const percent = setup.limit > 0 ? (setup.spent / setup.limit) * 100 : 100;
  const left = setup.limit - setup.spent;
  return (
    <Card className="text-center">
      <h2 className="text-2xl font-semibold tracking-tight">Enjoy it, mindfully.</h2>
      <p className="mt-2 text-muted">
        We&apos;ve added {money.format(item.price)} for {item.name} to this month&apos;s spending.
      </p>
      <div className="mt-6 text-left">
        <ProgressBar percent={percent} label="Spending limit used" />
      </div>
      <div className="mt-5 rounded-2xl bg-cream/70 px-4 py-3 text-left">
        <p className="text-xs text-muted">Left in your Spending pod</p>
        <p className={`text-3xl font-semibold tabular-nums ${left < 0 ? "text-red-600" : "text-forest"}`}>
          {money.format(Math.max(left, 0))}
        </p>
        {left < 0 && <p className="mt-1 text-sm text-red-600">{money.format(-left)} over your limit</p>}
      </div>
      {item.link && (
        <a href={item.link} target="_blank" rel="noopener noreferrer" className="mt-4 inline-block text-sm font-medium text-forest underline underline-offset-4">
          Open product link
        </a>
      )}
      <PrimaryButton className="mt-6" onClick={onNext}>
        Done
      </PrimaryButton>
    </Card>
  );
}

/* ---------- Demo ---------- */

const DEMO_SETUP: Setup = { limit: 1000, spent: 760, goalName: "Birthday", goalAmount: 500, savingsRate: 50 };
const DEMO_ITEM: Item = { name: "AirPods", price: 120, link: "" };
const DEMO_COACH = "Give the AirPods a 24-hour pause. If you still want them tomorrow, they'll still be there.";

type DemoState = {
  screen: "setup" | "pause" | "result";
  step: number;
  values: SetupValues;
  itemName: string;
  itemPrice: string;
  highlight?: "alert" | "save";
  caption: string;
};

const DEMO_START: DemoState = {
  screen: "setup",
  step: 0,
  values: EMPTY_SETUP,
  itemName: "",
  itemPrice: "",
  caption: "Tell Pause your monthly spending limit",
};

/** Builds the scripted timeline: [time in ms, state update]. */
function buildDemoScript(): { events: [number, (s: DemoState) => DemoState][]; total: number } {
  const events: [number, (s: DemoState) => DemoState][] = [];
  let t = 500;
  const at = (dt: number, fn: (s: DemoState) => DemoState) => {
    t += dt;
    events.push([t, fn]);
  };
  const typeSetup = (field: keyof SetupValues, text: string) => {
    for (let i = 1; i <= text.length; i++) at(90, (s) => ({ ...s, values: { ...s.values, [field]: text.slice(0, i) } }));
  };
  const typeItem = (field: "itemName" | "itemPrice", text: string) => {
    for (let i = 1; i <= text.length; i++) at(90, (s) => ({ ...s, [field]: text.slice(0, i) }));
  };

  typeSetup("limit", "1000");
  at(650, (s) => ({ ...s, step: 1, caption: "…and what you've spent so far" }));
  typeSetup("spent", "760");
  at(650, (s) => ({ ...s, step: 2, caption: "Pick something to save for" }));
  typeSetup("goalName", "Birthday");
  at(200, (s) => s);
  typeSetup("goalAmount", "500");
  at(650, (s) => ({ ...s, step: 3, caption: "…and how much you save each month" }));
  typeSetup("rate", "50");
  at(750, (s) => ({ ...s, screen: "pause", caption: "Tempted? Pause first." }));
  typeItem("itemName", "AirPods");
  at(150, (s) => s);
  typeItem("itemPrice", "120");
  at(750, (s) => ({ ...s, screen: "result", caption: "See where it comes from, and what it really costs" }));
  at(2600, (s) => ({ ...s, highlight: "alert", caption: "Heads up: this pushes you past your 80% alert" }));
  at(2800, (s) => ({ ...s, highlight: "save", caption: "Tap “Save it instead” and watch your savings grow" }));
  t += 3000;
  return { events, total: t };
}

function DemoWalkthrough({ onExit }: { onExit: () => void }) {
  const [state, setState] = useState<DemoState>(DEMO_START);
  const [{ events, total }] = useState(buildDemoScript);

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
        {state.screen === "setup" && (
          <SetupFlow initial={null} onDone={noop} demo={{ step: state.step, values: state.values }} />
        )}
        {state.screen === "pause" && (
          <PauseCard setup={DEMO_SETUP} onPause={noop} onEditSetup={noop} demo={{ name: state.itemName, price: state.itemPrice }} />
        )}
        {state.screen === "result" && (
          <ResultCard
            setup={DEMO_SETUP}
            item={DEMO_ITEM}
            analysis={analyze(DEMO_SETUP, DEMO_ITEM.price)}
            coach={DEMO_COACH}
            coachLoading={false}
            onSave={noop}
            onBuy={noop}
            onBack={noop}
            highlight={state.highlight}
          />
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

type View = "setup" | "pause" | "result" | "saved" | "bought" | "demo";

export default function PauseApp() {
  const [setup, setSetup] = useState<Setup | null>(() => loadSetup());
  const [savedTotal, setSavedTotal] = useState<number>(() => loadSaved());
  const [view, setView] = useState<View>(() => (loadSetup() ? "pause" : "setup"));
  const [item, setItem] = useState<Item | null>(null);
  const [coach, setCoach] = useState("");
  const [coachLoading, setCoachLoading] = useState(false);

  const persistSetup = (s: Setup) => {
    setSetup(s);
    localStorage.setItem(SETUP_KEY, JSON.stringify(s));
  };

  const handlePause = async (it: Item) => {
    if (!setup) return;
    setItem(it);
    setView("result");
    setCoachLoading(true);
    const a = analyze(setup, it.price);
    try {
      const res = await fetch("/api/coach", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          itemName: it.name,
          price: it.price,
          pod: a.pod,
          percentUsed: a.percentAfter,
          goalName: setup.goalName,
          daysOfSavings: a.daysOfSavings,
        }),
      });
      const data = await res.json();
      setCoach(data.line);
    } catch {
      setCoach(`Give the ${it.name} a 24-hour pause. If you still want it tomorrow, it'll still be there.`);
    } finally {
      setCoachLoading(false);
    }
  };

  const exitDemo = useCallback(() => {
    setView("setup");
    window.scrollTo({ top: 0 });
  }, []);

  const handleSave = () => {
    if (!item) return;
    const total = savedTotal + item.price;
    setSavedTotal(total);
    localStorage.setItem(SAVED_KEY, String(total));
    setView("saved");
  };

  const handleBuy = () => {
    if (!item || !setup) return;
    persistSetup({ ...setup, spent: setup.spent + item.price });
    setView("bought");
  };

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
            <p className="text-xs text-muted">Breathe before you buy</p>
          </div>
        </div>
        {savedTotal > 0 && (
          <div className="text-right leading-tight">
            <p className="text-[11px] text-muted">Saved with Pause</p>
            <p className="font-semibold tabular-nums text-forest">{money.format(savedTotal)}</p>
          </div>
        )}
      </header>

      <main className="flex-1">
        {view === "setup" && (
          <SetupFlow
            initial={setup}
            onDone={(s) => {
              persistSetup(s);
              setView("pause");
            }}
            onCancel={setup ? () => setView("pause") : undefined}
            onTryDemo={() => {
              persistSetup(DEMO_SETUP);
              setView("pause");
            }}
            onWatchDemo={() => setView("demo")}
          />
        )}
        {view === "demo" && <DemoWalkthrough onExit={exitDemo} />}
        {view === "pause" && setup && <PauseCard setup={setup} onPause={handlePause} onEditSetup={() => setView("setup")} />}
        {view === "result" && setup && item && (
          <ResultCard
            setup={setup}
            item={item}
            analysis={analyze(setup, item.price)}
            coach={coach}
            coachLoading={coachLoading}
            onSave={handleSave}
            onBuy={handleBuy}
            onBack={() => setView("pause")}
          />
        )}
        {view === "saved" && item && <CelebrationCard amount={item.price} total={savedTotal} onNext={() => setView("pause")} />}
        {view === "bought" && item && setup && <BoughtCard item={item} setup={setup} onNext={() => setView("pause")} />}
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
