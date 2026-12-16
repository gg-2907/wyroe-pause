// Server-only: the Fireworks key is read from the environment here and never
// sent to the browser.

const FIREWORKS_URL = "https://api.fireworks.ai/inference/v1/chat/completions";
const DEFAULT_MODEL = "accounts/fireworks/models/llama-v3p1-8b-instruct";

type CoachRequest = {
  itemName?: string;
  price?: number;
  pod?: "Spending" | "Savings";
  percentUsed?: number;
  goalName?: string;
  daysOfSavings?: number;
};

function fallbackLine(itemName: string, price: number, pod: string): string {
  if (pod === "Savings") {
    return `This ${itemName} would dip into your savings. Sleep on it for 24 hours. If you still want it tomorrow, it'll still be there.`;
  }
  if (price >= 50) {
    return `Try a 24-hour pause on the ${itemName}. Check if a second-hand or older model gets you 80% of the joy for half the price.`;
  }
  return `Before buying the ${itemName}, check if you already own something that does the job. Small buys add up quietly.`;
}

export async function POST(request: Request) {
  let body: CoachRequest = {};
  try {
    body = await request.json();
  } catch {
    // ignore, fall through to defaults
  }

  const itemName = String(body.itemName ?? "this item").slice(0, 120);
  const price = Number(body.price) || 0;
  const pod = body.pod === "Savings" ? "Savings" : "Spending";
  const fallback = fallbackLine(itemName, price, pod);

  const apiKey = process.env.FIREWORKS_API_KEY;
  if (!apiKey) {
    return Response.json({ line: fallback, source: "fallback" });
  }

  const prompt = [
    `Someone is about to impulse-buy "${itemName}" for $${price.toFixed(2)}.`,
    `It would come from their ${pod} pod.`,
    body.percentUsed != null
      ? `After this buy they'd have used ${Math.round(body.percentUsed)}% of their monthly spending limit.`
      : "",
    body.goalName && body.daysOfSavings != null
      ? `It equals ${body.daysOfSavings.toFixed(1)} days of saving toward their "${body.goalName}" goal.`
      : "",
    "Reply with ONE short, warm, non-judgmental sentence (max 30 words) suggesting either one specific cheaper alternative or a 24-hour wait. No preamble, no quotes, no emojis.",
  ]
    .filter(Boolean)
    .join(" ");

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
              "You are Pause, a calm, kind money coach that helps people avoid impulse buys.",
          },
          { role: "user", content: prompt },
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
