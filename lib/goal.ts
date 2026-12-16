// Shared, pure goal maths, used by both the client UI and the coach API route.

export type Goal = {
  name: string;
  target: number;
  deadline: string; // YYYY-MM-DD (local date)
  saved: number;
};

const DAY_MS = 86_400_000;

/** Round money up to the next whole dollar, ignoring float noise (e.g. 100.0000001). */
export const ceilMoney = (n: number) => Math.ceil(n - 1e-9);

/** "My birthday" → "birthday", so "your [goal]" reads naturally ("your birthday", not "your My birthday"). */
export function goalPhrase(name: string): string {
  const stripped = name.trim().replace(/^my\s+/i, "");
  return stripped || name.trim();
}

const POD_EMOJI: [RegExp, string][] = [
  [/birthday|bday|party/i, "🎂"],
  [/trip|travel|holiday|vacation|flight|japan|europe|beach/i, "✈️"],
  [/wedding|ring|engage/i, "💍"],
  [/house|home|rent|deposit|apartment|flat/i, "🏠"],
  [/car|scooter/i, "🚗"],
  [/bike|cycle/i, "🚲"],
  [/laptop|computer|macbook|pc/i, "💻"],
  [/phone|iphone/i, "📱"],
  [/school|college|tuition|course|uni/i, "🎓"],
  [/gift|present|christmas/i, "🎁"],
  [/baby/i, "👶"],
  [/pet|dog|cat|puppy/i, "🐾"],
  [/concert|music|guitar|festival/i, "🎵"],
  [/emergency|rainy|safety/i, "🛟"],
];

/** "My birthday" → "Birthday Pod 🎂". The one savings goal is shown as a Pod in the UI. */
export function podName(name: string, withEmoji = true): string {
  const phrase = goalPhrase(name);
  const title = phrase.charAt(0).toUpperCase() + phrase.slice(1);
  const base = /\bpod$/i.test(title) ? title : `${title} Pod`;
  if (!withEmoji) return base;
  const emoji = POD_EMOJI.find(([re]) => re.test(name))?.[1] ?? "🎯";
  return `${base} ${emoji}`;
}

const pad = (n: number) => String(n).padStart(2, "0");

export function toISODate(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function parseISODate(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

function startOfToday(): Date {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}

export function isoInDays(days: number): string {
  const d = startOfToday();
  d.setDate(d.getDate() + days);
  return toISODate(d);
}

export function isoInMonths(months: number): string {
  const d = startOfToday();
  d.setMonth(d.getMonth() + months);
  return toISODate(d);
}

export function daysUntil(iso: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return NaN;
  return Math.round((parseISODate(iso).getTime() - startOfToday().getTime()) / DAY_MS);
}

/** Whole weeks left (rounded up), never less than 1 so weekly maths stays finite. */
export function weeksUntil(iso: string): number {
  const days = daysUntil(iso);
  return Math.max(1, Math.ceil((Number.isFinite(days) ? days : 7) / 7));
}

export function timeLeftLabel(iso: string): string {
  const days = daysUntil(iso);
  if (!Number.isFinite(days)) return "";
  if (days < 0) return "past your date";
  if (days === 0) return "due today";
  if (days < 14) return `${days} day${days === 1 ? "" : "s"} left`;
  const weeks = weeksUntil(iso);
  return `${weeks} weeks left`;
}

export type Plan = { remaining: number; weeks: number; weekly: number };

export function plan(g: Goal): Plan {
  const remaining = Math.max(g.target - g.saved, 0);
  const weeks = weeksUntil(g.deadline);
  return { remaining, weeks, weekly: remaining > 0 ? ceilMoney(remaining / weeks) : 0 };
}

export type ItemImpact = Plan & {
  /** price ÷ (target − saved) × 100, or null when the goal is already funded */
  percentOfLeft: number | null;
  /** weekly saving needed if this is bought: (remaining + price) ÷ weeks, rounded up */
  weeklyAfter: number;
  /** price ÷ weekly, rounded up; null when there's no weekly target */
  slipWeeks: number | null;
  atRisk: boolean;
};

export const RISK_PERCENT = 25;

export function itemImpact(g: Goal, price: number): ItemImpact {
  const p = plan(g);
  const percentOfLeft = p.remaining > 0 ? (price / p.remaining) * 100 : null;
  return {
    ...p,
    percentOfLeft,
    weeklyAfter: ceilMoney((p.remaining + price) / p.weeks),
    slipWeeks: p.weekly > 0 ? Math.ceil(price / p.weekly - 1e-9) : null,
    atRisk: percentOfLeft !== null && percentOfLeft >= RISK_PERCENT,
  };
}

export function fallbackCoachLine(goalName: string): string {
  return `Sales come back. Your ${goalPhrase(goalName)} doesn't. Wait 24 hours?`;
}
