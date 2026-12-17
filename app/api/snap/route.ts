// Model A (vision): read a cart/checkout screenshot and return {items: [{name, price}], total, currency}.
// The image is only held in memory for this request. It's never written to disk, logged or stored.

import { MAX_UPLOAD_BYTES, type RetryReason, readCartWithRetry } from "@/lib/cart";
import { type ChatMessage, FireworksError, VISION_MODEL, chat, fireworksKey } from "@/lib/fireworks";

// Note: no empty-cart example here. Showing the model a ready-made {"items": []} answer made it
// occasionally copy that template instead of reading the screenshot.
const PROMPT = `You read screenshots of online shopping carts and checkout pages.
Look at the attached image carefully and list every product line you can see.

Return ONLY a JSON object (no code fences, no other text) in this shape:
{"items": [{"name": "<product name>", "price": <number>}], "total": <number or null>, "currency": "<ISO code or null>"}

Rules:
- One entry per product line. "price" is that line's amount as shown (already multiplied by quantity), as a plain number like 129 or 12.5, with no currency symbol.
- Keep product names short and as written; drop sizes and colours unless they are part of the name.
- Do NOT list subtotal, tax, shipping, delivery, discounts, fees or the order total as items.
- "total" is the order total shown on the page, or null. "currency" is the 3-letter ISO code such as "USD", or null.
- Only if there are truly no products with prices in the image, return an empty "items" list and add a short "reason" saying what the image shows instead.`;

const RETRY: Record<RetryReason, string> = {
  invalid: `That reply was not valid JSON in the required shape. Reply again with ONLY the JSON object: no code fences, no explanation.
It must look like: {"items": [{"name": "Desk lamp", "price": 34.99}], "total": 34.99, "currency": "USD"}`,
  empty: `Look at the attached image again, carefully, from top to bottom. Shopping carts list products with a name and a price next to each.
List every product line you can see with its price. Reply with ONLY the JSON object. Return an empty "items" list only if the image truly contains no products with prices, and say why in "reason".`,
};

const fail = (status: number, error: string, message: string) => Response.json({ error, message }, { status });

export async function POST(request: Request) {
  // Refuse oversized bodies before reading them: 5 MB of JPEG is ~6.7 MB as base64.
  const declared = Number(request.headers.get("content-length") || 0);
  if (declared > MAX_UPLOAD_BYTES * 1.4 + 1024) return fail(413, "too_large", "That image is too big. Try a screenshot under 5 MB.");

  let image = "";
  try {
    image = String((await request.json())?.image ?? "");
  } catch {
    return fail(400, "bad_image", "Couldn't read that image. Please type it in.");
  }

  const match = /^data:image\/jpeg;base64,([A-Za-z0-9+/]+={0,2})$/.exec(image);
  if (!match) return fail(400, "bad_image", "Please upload a picture (JPEG, PNG or a screenshot).");
  const bytes = Buffer.from(match[1], "base64");
  if (bytes.length > MAX_UPLOAD_BYTES) return fail(413, "too_large", "That image is too big. Try a screenshot under 5 MB.");
  if (!(bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff)) return fail(400, "bad_image", "That file isn't a valid image.");

  if (!fireworksKey()) {
    return fail(503, "not_configured", "AI reading isn't set up yet (no Fireworks key). Please type it in.");
  }

  const messages: ChatMessage[] = [
    { role: "system", content: PROMPT },
    {
      role: "user",
      content: [
        { type: "text", text: "Read this cart." },
        { type: "image_url", image_url: { url: image } },
      ],
    },
  ];

  // Server-side only: log the model's raw replies so a bad read can be diagnosed. In production only failures are
  // logged (a reply is a list of someone's purchases). The image itself is never logged.
  const replies: string[] = [];
  const logReplies = (label: string) => {
    if (process.env.NODE_ENV === "production" && label === "ok" && process.env.SNAP_DEBUG !== "1") return;
    replies.forEach((r, i) => console.info(`[snap] ${label} · attempt ${i + 1} raw reply:\n${r.slice(0, 1500)}`));
  };

  const started = performance.now();
  try {
    // Validate the JSON. If it fails, retry once (showing the model its reply), then ask the user to type it in.
    const outcome = await readCartWithRetry((previous) => {
      const convo: ChatMessage[] = previous
        ? [...messages, { role: "assistant", content: previous.reply.slice(0, 2000) }, { role: "user", content: RETRY[previous.reason] }]
        : messages;
      return chat({ model: VISION_MODEL, messages: convo, maxTokens: 1200, temperature: 0, timeoutMs: 25_000 });
    }, 2, (_attempt, reply) => replies.push(reply));
    const ms = Math.round(performance.now() - started);
    logReplies(outcome.ok ? "ok" : outcome.reason);
    if (outcome.ok) return Response.json({ ...outcome.cart, ms, attempts: outcome.attempts, model: VISION_MODEL });
    return outcome.reason === "no_items"
      ? fail(422, "no_items", "Couldn't find any items in that picture. Please type it in.")
      : fail(422, "unreadable", "Couldn't read that cart clearly. Please type it in.");
  } catch (e) {
    const err = e as FireworksError & { name?: string };
    console.error("[snap] vision call failed:", err.status ?? err.name, err.message.slice(0, 200));
    const timedOut = err.name === "TimeoutError" || err.name === "AbortError";
    return fail(502, timedOut ? "timeout" : "ai_error", timedOut ? "Reading took too long. Please type it in." : "Couldn't read that cart right now. Please type it in.");
  }
}
