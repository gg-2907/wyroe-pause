// Server-only: the Fireworks key is read from the environment here and never
// sent to the browser.

import { fallbackCoachLine, podName } from "@/lib/goal";

const FIREWORKS_URL = "https://api.fireworks.ai/inference/v1/chat/completions";
const DEFAULT_MODEL = "accounts/fireworks/models/llama-v3p1-8b-instruct";

type CoachRequest = {
  itemName?: string;
  price?: number;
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

export async function POST(request: Request) {
  let body: CoachRequest = {};
  try {
    body = await request.json();
  } catch {
    // ignore, fall through to defaults
  }

  const itemName = String(body.itemName ?? "this item").slice(0, 120);
  const goalName = String(body.goalName ?? "goal").slice(0, 60) || "goal";
  const price = num(body.price) ?? 0;
  const fallback = fallbackCoachLine(goalName);

  const apiKey = process.env.FIREWORKS_API_KEY;
  if (!apiKey) {
    return Response.json({ line: fallback, source: "fallback" });
  }

  const target = num(body.target);
  const saved = num(body.saved);
  const weeksLeft = num(body.weeksLeft);
  const weeklyNow = num(body.weeklyNow);
  const weeklyAfter = num(body.weeklyAfter);
  const slipWeeks = num(body.slipWeeks);
  const percentOfLeft = num(body.percentOfLeft);

  const facts = [
    `They're saving for "${goalName}" in a savings pot called their "${podName(goalName, false)}".`,
    target != null && saved != null ? `Target $${target}, saved $${saved} so far.` : "",
    weeksLeft != null ? `${weeksLeft} weeks left.` : "",
    `They're tempted to buy "${itemName}" for $${price.toFixed(2)}.`,
    percentOfLeft != null ? `That's ${Math.round(percentOfLeft)}% of what's left to save.` : "",
    weeklyNow != null && weeklyAfter != null ? `It would raise their weekly saving from $${weeklyNow} to $${weeklyAfter}.` : "",
    slipWeeks != null ? `Or the goal slips ${slipWeeks} week${slipWeeks === 1 ? "" : "s"}.` : "",
  ]
    .filter(Boolean)
    .join(" ");

  const instruction =
    "Reply with ONE short, warm, non-judgmental sentence (max 25 words) that names their goal and nudges them to wait 24 hours or pick a cheaper alternative. No preamble, no quotes, no emojis.";

  try {
    const res = await fetch(FIREWORKS_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: process.env.FIREWORKS_MODEL || DEFAULT_MODEL,
        messages: [
          {
            role: "system",
            content:
              "You are Pause, a calm, kind money coach. You help people protect a savings goal they care about from impulse buys.",
          },
          { role: "user", content: `${facts} ${instruction}` },
        ],
        max_tokens: 80,
        temperature: 0.7,
      }),
      signal: AbortSignal.timeout(8000),
    });

    if (!res.ok) throw new Error(`Fireworks responded ${res.status}`);
    const data = await res.json();
    const line: string | undefined = data?.choices?.[0]?.message?.content?.trim();
    if (!line) throw new Error("Empty response");

    return Response.json({ line: line.replace(/^["']|["']$/g, ""), source: "ai" });
  } catch (err) {
    console.error("[coach] Fireworks call failed:", (err as Error).message);
    return Response.json({ line: fallback, source: "fallback" });
  }
}
