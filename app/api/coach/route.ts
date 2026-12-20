// Model B (fast text): write one short, goal-aware nudge using the cart items and the Pod goal.
// Server-only. Falls back to a friendly built-in line if the key is missing or the call fails.
// Streams NDJSON lines: {"delta": "..."} while the model talks, then {"done": true, line, source, model, ms}.

import { fallbackCoachLine, podRef } from "@/lib/goal";
import { TEXT_MODEL, fireworksKey, openChatStream } from "@/lib/fireworks";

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

const encoder = new TextEncoder();
const line = (obj: unknown) => encoder.encode(`${JSON.stringify(obj)}\n`);
const STREAM_HEADERS = {
  "Content-Type": "application/x-ndjson; charset=utf-8",
  "Cache-Control": "no-store, no-transform",
  "X-Accel-Buffering": "no",
};

/** Stream a ready-made line (no AI involved). */
function streamFixed(text: string, ms: number) {
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(line({ delta: text }));
      controller.enqueue(line({ done: true, line: text, source: "fallback", model: null, ms }));
      controller.close();
    },
  });
  return new Response(body, { headers: STREAM_HEADERS });
}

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

  if (!fireworksKey()) return streamFixed(fallback, 0);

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

  const mustSay = `You MUST include the exact phrase "${podRef(goalName)}" in your reply.`;
  const instruction =
    items.length > 1
      ? `${mustSay} Reply with ONE short, warm, non-judgmental sentence (max 28 words) that mentions "${podRef(goalName)}" and suggests either dropping a specific item from the cart, a cheaper alternative, or waiting 24 hours. No preamble, no quotes, no emojis.`
      : `${mustSay} Reply with ONE short, warm, non-judgmental sentence (max 25 words) that mentions "${podRef(goalName)}" and suggests a cheaper alternative or waiting 24 hours. No preamble, no quotes, no emojis.`;

  const started = performance.now();
  let stream: Awaited<ReturnType<typeof openChatStream>>;
  try {
    stream = await openChatStream({
      model: TEXT_MODEL,
      maxTokens: 400,
      temperature: 0.7,
      timeoutMs: 10_000,
      messages: [
        { role: "system", content: "You are Pause, a calm, kind money coach. You help people protect a savings goal they care about from impulse buys." },
        { role: "user", content: `${facts} ${instruction}` },
      ],
    });
  } catch (err) {
    console.error("[coach] Fireworks call failed:", (err as Error).message.slice(0, 200));
    return streamFixed(fallback, Math.round(performance.now() - started));
  }

  const bodyStream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let full = "";
      let sentAny = false;
      try {
        for await (const delta of stream.deltas) {
          full += delta;
          let out = delta;
          if (!sentAny) {
            out = out.replace(/^[\s"']+/, ""); // no leading blank line or opening quote
            if (!out) continue;
            sentAny = true;
          }
          controller.enqueue(line({ delta: out }));
        }
      } catch (err) {
        console.error("[coach] stream interrupted:", (err as Error).message.slice(0, 200));
      }

      const clean = full.split("\n").find((l) => l.trim())?.trim().replace(/^["']|["']$/g, "") ?? "";
      const ms = Math.round(performance.now() - started);
      if (clean) {
        controller.enqueue(line({ done: true, line: clean, source: "ai", model: TEXT_MODEL, ms }));
      } else {
        // Nothing usable came back (empty reply or stream failed before any text): send the fallback.
        controller.enqueue(line({ delta: fallback }));
        controller.enqueue(line({ done: true, line: fallback, source: "fallback", model: null, ms }));
      }
      controller.close();
    },
  });

  return new Response(bodyStream, { headers: STREAM_HEADERS });
}
