// Model A (vision): read a cart/checkout screenshot and return {items: [{name, price}], total, currency}.
// The image is only held in memory for this request. It's never written to disk, logged or stored.

import { MAX_UPLOAD_BYTES, readCartWithRetry } from "@/lib/cart";
import { type ChatMessage, FireworksError, VISION_MODEL, chat, fireworksKey } from "@/lib/fireworks";

const PROMPT = `You read screenshots of online shopping carts and checkout pages.
Return ONLY a JSON object, no other text:
{"items": [{"name": string, "price": number}], "total": number | null, "currency": string | null}

Rules:
- One entry per product line in the cart. "price" is that line's amount as shown (already multiplied by quantity), as a plain number without currency symbols.
- Keep product names short and as written; drop sizes/colours unless they are part of the name.
- Do NOT include subtotal, tax, shipping, discounts, fees or the order total as items.
- "total" is the order total shown on the page (or null if none). "currency" is the 3-letter ISO code (e.g. "USD") or null.
- If the image is not a shopping cart or checkout, return {"items": [], "total": null, "currency": null}.`;

const RETRY = `That reply was not valid. Reply again with ONLY the JSON object in exactly this shape:
{"items": [{"name": "Example item", "price": 12.5}], "total": 12.5, "currency": "USD"}`;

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

  const started = performance.now();
  try {
    // Validate the JSON. If it fails, retry once (showing the model its reply), then ask the user to type it in.
    const outcome = await readCartWithRetry((previous) => {
      const convo: ChatMessage[] = previous
        ? [...messages, { role: "assistant", content: previous.slice(0, 2000) }, { role: "user", content: RETRY }]
        : messages;
      return chat({ model: VISION_MODEL, messages: convo, maxTokens: 1200, temperature: 0, timeoutMs: 25_000 });
    });
    const ms = Math.round(performance.now() - started);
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
