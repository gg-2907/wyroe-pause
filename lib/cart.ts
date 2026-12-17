// Cart shapes and validation, shared by the /api/snap route and the UI. Pure: no Node or browser APIs.

export type CartItem = { name: string; price: number };
export type Cart = { items: CartItem[]; total: number | null; currency: string | null };

/** Upload cap for the resized JPEG (the browser shrinks screenshots to ≤1600px first). */
export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
export const MAX_IMAGE_SIDE = 1600;
const MAX_ITEMS = 30;

/**
 * Money from a model: 129, "129.00", "$1,299.00", "1.299,00 €", "USD 45".
 * Returns 0 for free lines ("Free", 0) so callers can skip them, and null when it isn't a price at all.
 */
export function toMoney(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) && v >= 0 && v < 1_000_000 ? Math.round(v * 100) / 100 : null;
  if (typeof v !== "string") return null;
  if (/^\s*free\s*$/i.test(v)) return 0;
  let s = v.replace(/[^\d.,]/g, "");
  if (!/\d/.test(s)) return null;
  const lastComma = s.lastIndexOf(",");
  const lastDot = s.lastIndexOf(".");
  if (lastComma > -1 && lastDot > -1) {
    // Whichever separator comes last is the decimal point.
    s = lastComma > lastDot ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
  } else if (lastComma > -1) {
    const decimals = s.length - lastComma - 1;
    s = (s.match(/,/g) || []).length === 1 && decimals > 0 && decimals <= 2 ? s.replace(",", ".") : s.replace(/,/g, "");
  } else if ((s.match(/\./g) || []).length > 1) {
    s = s.replace(/\./g, "");
  }
  const n = parseFloat(s);
  return Number.isFinite(n) && n >= 0 && n < 1_000_000 ? Math.round(n * 100) / 100 : null;
}

/** Every balanced {...} block in the text, skipping braces inside JSON strings. */
function jsonCandidates(text: string): string[] {
  const out: string[] = [];
  for (let start = text.indexOf("{"); start !== -1; start = text.indexOf("{", start + 1)) {
    let depth = 0;
    let inString = false;
    for (let i = start; i < text.length; i++) {
      const ch = text[i];
      if (inString) {
        if (ch === "\\") i++;
        else if (ch === '"') inString = false;
      } else if (ch === '"') inString = true;
      else if (ch === "{") depth++;
      else if (ch === "}" && --depth === 0) {
        out.push(text.slice(start, i + 1));
        break;
      }
    }
  }
  return out;
}

/**
 * The cart JSON in a model reply. Tolerates ```json fences, prose before/after, and other {...} blocks
 * (e.g. an example). Prefers the last object that has an "items"-like key, since that's usually the answer.
 */
export function extractJson(text: string): unknown {
  const unfenced = text.replace(/```(?:json|JSON)?\s*([\s\S]*?)```/g, "$1").trim();
  try {
    return JSON.parse(unfenced);
  } catch {
    // fall through to scanning
  }
  const parsed: unknown[] = [];
  for (const c of jsonCandidates(unfenced)) {
    try {
      parsed.push(JSON.parse(c));
    } catch {
      // not JSON, keep looking
    }
  }
  const hasItems = (v: unknown) => !!v && typeof v === "object" && ITEM_KEYS.some((k) => k in (v as object));
  return [...parsed].reverse().find(hasItems) ?? parsed[0];
}

const ITEM_KEYS = ["items", "products", "line_items", "lineItems"];
const NAME_KEYS = ["name", "title", "product", "product_name", "description"];
const PRICE_KEYS = ["price", "amount", "line_total", "lineTotal", "total_price", "total"];
const pick = (rec: Record<string, unknown>, keys: string[]) => keys.map((k) => rec[k]).find((v) => v != null);

/**
 * Strictly check the model's JSON against {items: [{name, price}], total, currency}.
 * Returns the cleaned cart, or null if the shape is wrong (which triggers one retry).
 * A valid reply with zero items means "no cart in this picture", not invalid JSON.
 */
export function validateCart(raw: unknown): Cart | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const list = pick(obj, ITEM_KEYS);
  if (!Array.isArray(list) || list.length > MAX_ITEMS) return null;

  const items: CartItem[] = [];
  for (const it of list) {
    if (!it || typeof it !== "object") return null;
    const rec = it as Record<string, unknown>;
    const rawName = pick(rec, NAME_KEYS);
    const name = typeof rawName === "string" ? rawName.replace(/\s+/g, " ").trim().slice(0, 120) : "";
    const price = toMoney(pick(rec, PRICE_KEYS));
    if (!name || price === null) return null; // not a usable line → invalid, triggers the retry
    if (price === 0) continue; // free gifts / samples aren't part of the decision
    items.push({ name, price });
  }

  const rawTotal = pick(obj, ["total", "order_total", "grand_total"]);
  const total = rawTotal == null ? null : toMoney(rawTotal) || null;
  if (rawTotal != null && toMoney(rawTotal) === null) return null;
  const currency = typeof obj.currency === "string" && /^[A-Za-z]{3}$/.test(obj.currency.trim()) ? obj.currency.trim().toUpperCase() : null;
  return { items, total, currency };
}

export type ReadOutcome =
  | { ok: true; cart: Cart; attempts: number }
  | { ok: false; reason: "unreadable" | "no_items"; attempts: number };

/** Why the previous attempt needs a retry: its JSON was invalid, or it claimed the cart was empty. */
export type RetryReason = "invalid" | "empty";

/**
 * Ask the model, validate its JSON, and retry once (with a stricter prompt) if the reply is invalid
 * OR claims there are no items. An empty answer is the costliest mistake, so it gets a second look.
 */
export async function readCartWithRetry(
  ask: (previous: { reply: string; reason: RetryReason } | null) => Promise<string>,
  maxAttempts = 2,
  onReply?: (attempt: number, reply: string) => void,
): Promise<ReadOutcome> {
  let previous: { reply: string; reason: RetryReason } | null = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const reply = await ask(previous);
    onReply?.(attempt, reply);
    const cart = validateCart(extractJson(reply));
    if (cart?.items.length) return { ok: true, cart, attempts: attempt };
    previous = { reply, reason: cart ? "empty" : "invalid" };
  }
  return { ok: false, reason: previous?.reason === "empty" ? "no_items" : "unreadable", attempts: maxAttempts };
}

/** "Earbuds + Case" / "Earbuds + Case + Cable" / "Earbuds + Case + 2 more". */
export function cartLabel(names: string[]): string {
  if (names.length <= 3) return names.join(" + ");
  return `${names.slice(0, 2).join(" + ")} + ${names.length - 2} more`;
}

export const sumPrices = (items: CartItem[]) => Math.round(items.reduce((s, i) => s + i.price, 0) * 100) / 100;
