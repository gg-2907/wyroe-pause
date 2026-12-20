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

/**
 * Lowercase-friendly phrase for the coach: "My birthday" → "birthday", "Birthday" → "birthday",
 * while camel-case names keep their case ("iPhone" → "iPhone"). Used as "your [phrase] Pod".
 * Everywhere in the UI the goal name is shown exactly as typed.
 */
export function goalPhrase(name: string): string {
  const stripped = name.trim().replace(/^my\s+/i, "") || name.trim();
  // Lowercase a plain first word ("Birthday" → "birthday") but keep names like "iPhone".
  return stripped.replace(/^(\S+)/, (w) => (/[A-Z]/.test(w.slice(1)) ? w : w[0].toLowerCase() + w.slice(1)));
}

/** The way the coach refers to the goal: "your birthday Pod". */
export function podRef(name: string): string {
  return `your ${goalPhrase(name)} Pod`;
}

// Whole-word matches only, so "card" isn't a car and "unicorn" isn't uni.
const POD_EMOJI: [RegExp, string][] = [
  [/\b(birthday|bday|party)\b/i, "🎂"],
  [/\b(trip|travel|holiday|vacation|flight|japan|europe|beach)\b/i, "✈️"],
  [/\b(wedding|ring|engagement)\b/i, "💍"],
  [/\b(house|home|rent|deposit|apartment|flat)\b/i, "🏠"],
  [/\b(car|scooter)\b/i, "🚗"],
  [/\b(bike|bicycle|cycling)\b/i, "🚲"],
  [/\b(laptop|computer|macbook|pc)\b/i, "💻"],
  [/\b(phone|iphone|pixel|galaxy)\b/i, "📱"],
  [/\b(school|college|tuition|course|uni|university)\b/i, "🎓"],
  [/\b(gift|gifts|present|presents|christmas)\b/i, "🎁"],
  [/\bbaby\b/i, "👶"],
  [/\b(pet|dog|cat|puppy|kitten)\b/i, "🐾"],
  [/\b(concert|music|guitar|festival)\b/i, "🎵"],
  [/\b(emergency|rainy day|safety net)\b/i, "🛟"],
];

/** The Pod's emoji, picked from the goal name ("My birthday" → 🎂). The name itself is never changed. */
export function podEmoji(name: string): string {
  return POD_EMOJI.find(([re]) => re.test(name))?.[1] ?? "🎯";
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

/** Always in days: "42 days left". */
export function timeLeftLabel(iso: string): string {
  const days = daysUntil(iso);
  if (!Number.isFinite(days)) return "";
  if (days < 0) return "past your date";
  if (days === 0) return "due today";
  return `${days} day${days === 1 ? "" : "s"} left`;
}

export type Plan = { remaining: number; weeks: number; weekly: number };

/**
 * Weeks left as an exact fraction of days (days left ÷ 7), so the weekly target doesn't jump
 * at week boundaries. Once the date has passed (or is today) everything is due within 1 week.
 */
export function weeksFraction(iso: string): number {
  const days = daysUntil(iso);
  return days > 0 ? days / 7 : 1;
}

/** weekly = (target − saved) ÷ (days left ÷ 7), rounded UP to the nearest dollar. */
export function plan(g: Goal): Plan {
  const remaining = Math.max(g.target - g.saved, 0);
  const weeks = weeksFraction(g.deadline);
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
  return `Sales come back. Your ${goalPhrase(goalName)} Pod doesn't. Wait 24 hours?`;
}
