// Cart shapes and validation, shared by the /api/snap route and the UI. Pure: no Node or browser APIs.

export type CartItem = { name: string; price: number };
export type Cart = { items: CartItem[]; total: number | null; currency: string | null };

/** Upload cap for the resized JPEG (the browser shrinks screenshots to ≤1600px first). */
export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
export const MAX_IMAGE_SIDE = 1600;
const MAX_ITEMS = 30;

function toMoney(v: unknown): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" ? parseFloat(v.replace(/[^\d.]/g, "")) : NaN;
  return Number.isFinite(n) && n > 0 && n < 1_000_000 ? Math.round(n * 100) / 100 : null;
}

/** The first {...} block in a model reply (tolerates code fences and stray words around it). */
export function extractJson(text: string): unknown {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end <= start) return undefined;
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    return undefined;
  }
}

/**
 * Strictly check the model's JSON against {items: [{name, price}], total, currency}.
 * Returns the cleaned cart, or null if the shape is wrong (which triggers one retry).
 * A valid reply with zero items means "no cart in this picture", not invalid JSON.
 */
export function validateCart(raw: unknown): Cart | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  if (!Array.isArray(obj.items) || obj.items.length > MAX_ITEMS) return null;

  const items: CartItem[] = [];
  for (const it of obj.items) {
    if (!it || typeof it !== "object") return null;
    const rec = it as Record<string, unknown>;
    const name = typeof rec.name === "string" ? rec.name.replace(/\s+/g, " ").trim().slice(0, 120) : "";
    const price = toMoney(rec.price);
    if (!name || price === null) return null;
    items.push({ name, price });
  }

  const total = obj.total == null ? null : toMoney(obj.total);
  if (obj.total != null && total === null) return null;
  const currency = typeof obj.currency === "string" && /^[A-Za-z]{3}$/.test(obj.currency.trim()) ? obj.currency.trim().toUpperCase() : null;
  return { items, total, currency };
}

export type ReadOutcome =
  | { ok: true; cart: Cart; attempts: number }
  | { ok: false; reason: "unreadable" | "no_items"; attempts: number };

/**
 * Ask the model, validate its JSON, and retry once if it's invalid.
 * `ask(previousReply)` gets the last (invalid) reply on the retry so it can be shown the mistake.
 */
export async function readCartWithRetry(ask: (previousReply: string | null) => Promise<string>, maxAttempts = 2): Promise<ReadOutcome> {
  let previous: string | null = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const reply = await ask(previous);
    const cart = validateCart(extractJson(reply));
    if (cart) return cart.items.length ? { ok: true, cart, attempts: attempt } : { ok: false, reason: "no_items", attempts: attempt };
    previous = reply;
  }
  return { ok: false, reason: "unreadable", attempts: maxAttempts };
}

/** "Earbuds + Case" / "Earbuds + Case + Cable" / "Earbuds + Case + 2 more". */
export function cartLabel(names: string[]): string {
  if (names.length <= 3) return names.join(" + ");
  return `${names.slice(0, 2).join(" + ")} + ${names.length - 2} more`;
}

export const sumPrices = (items: CartItem[]) => Math.round(items.reduce((s, i) => s + i.price, 0) * 100) / 100;
