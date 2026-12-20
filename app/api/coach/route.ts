// Model B (fast text): write one short, goal-aware nudge using the cart items and the Pod goal.
// Server-only. Falls back to a friendly built-in line if the key is missing or the call fails.

import { fallbackCoachLine, podRef } from "@/lib/goal";
import { TEXT_MODEL, chat, fireworksKey } from "@/lib/fireworks";

type CoachRequest = {
  itemName?: string;
  price?: number;
  items?: { name?: unknown; price?: unknown }[];
  goalName?: string;
  target?: number;
  saved?: number;
  weeksLeft?: number;
  weeklyNow?: number;
  weeklyAfter?: number;
  slipWeeks?: number | null;
  percentOfLeft?: number | null;
};

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const money = (n: number) => `$${n.toFixed(2).replace(/\.00$/, "")}`;

export async function POST(request: Request) {
  let body: CoachRequest = {};
  try {
    body = await request.json();
  } catch {
    // fall through to defaults
  }

  const itemName = String(body.itemName ?? "this item").slice(0, 160);
  const goalName = String(body.goalName ?? "goal").slice(0, 60) || "goal";
  const price = num(body.price) ?? 0;
  const fallback = fallbackCoachLine(goalName);

  if (!fireworksKey()) return Response.json({ line: fallback, source: "fallback" });

  const items = (Array.isArray(body.items) ? body.items : [])
    .slice(0, 10)
    .map((i) => ({ name: String(i?.name ?? "").slice(0, 80), price: num(i?.price) }))
    .filter((i) => i.name && i.price !== null) as { name: string; price: number }[];

  const target = num(body.target);
  const saved = num(body.saved);
  const weeksLeft = num(body.weeksLeft);
  const weeklyNow = num(body.weeklyNow);
  const weeklyAfter = num(body.weeklyAfter);
  const slipWeeks = num(body.slipWeeks);
  const percentOfLeft = num(body.percentOfLeft);

  const facts = [
    `Their savings goal lives in a Pod, and you must refer to it as "${podRef(goalName)}" — always those words, lowercase first letter, e.g. "your birthday Pod". Never use the raw goal name "${goalName}" alone.`,
    target != null && saved != null ? `Target ${money(target)}, saved ${money(saved)} so far.` : "",
    weeksLeft != null ? `About ${Math.round(weeksLeft)} weeks left.` : "",
    items.length > 1
      ? `Their cart: ${items.map((i) => `${i.name} (${money(i.price)})`).join(", ")}. Total ${money(price)}.`
      : `They're tempted to buy "${itemName}" for ${money(price)}.`,
    percentOfLeft != null ? `That's ${Math.round(percentOfLeft)}% of what's left to save.` : "",
    weeklyNow != null && weeklyAfter != null ? `Buying it raises their weekly saving from ${money(weeklyNow)} to ${money(weeklyAfter)}.` : "",
    slipWeeks != null ? `Or the goal slips ${slipWeeks} week${slipWeeks === 1 ? "" : "s"}.` : "",
  ]
    .filter(Boolean)
    .join(" ");

  const instruction =
    items.length > 1
      ? `Reply with ONE short, warm, non-judgmental sentence (max 28 words) that refers to the goal as "${podRef(goalName)}" and suggests either dropping a specific item from the cart, a cheaper alternative, or waiting 24 hours. No preamble, no quotes, no emojis.`
      : `Reply with ONE short, warm, non-judgmental sentence (max 25 words) that refers to the goal as "${podRef(goalName)}" and suggests a cheaper alternative or waiting 24 hours. No preamble, no quotes, no emojis.`;

  try {
    const line = await chat({
      model: TEXT_MODEL,
      maxTokens: 400,
      temperature: 0.7,
      timeoutMs: 10_000,
      messages: [
        { role: "system", content: "You are Pause, a calm, kind money coach. You help people protect a savings goal they care about from impulse buys." },
        { role: "user", content: `${facts} ${instruction}` },
      ],
    });
    const clean = line.split("\n").find((l) => l.trim())?.trim().replace(/^["']|["']$/g, "");
    if (!clean) throw new Error("Empty line");
    return Response.json({ line: clean, source: "ai", model: TEXT_MODEL });
  } catch (err) {
    console.error("[coach] Fireworks call failed:", (err as Error).message.slice(0, 200));
    return Response.json({ line: fallback, source: "fallback" });
  }
}
