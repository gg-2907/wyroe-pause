// Pure helpers for reading a product's name and price out of fetched HTML.
// No network or Node APIs here (except the injected fetch for the AI fallback), so it's easy to test.
// The HTML is only ever treated as text: nothing on the page is executed.

export type Found = { name: string | null; price: number | null; currency: string | null };

const EMPTY: Found = { name: null, price: null, currency: null };

/* ---------- small text utils ---------- */

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ndash: "–",
  mdash: "—",
  hellip: "…",
  reg: "®",
  trade: "™",
  copy: "©",
  rsquo: "’",
  lsquo: "‘",
  rdquo: "”",
  ldquo: "“",
};

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const code = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : m;
    }
    return NAMED_ENTITIES[e.toLowerCase()] ?? m;
  });
}

const squash = (s: string) => s.replace(/\s+/g, " ").trim();

/** Clean a product name: decode entities, collapse whitespace, drop a trailing " | Store" suffix, cap length. */
export function cleanName(raw: unknown, siteName?: string | null): string | null {
  if (typeof raw !== "string") return null;
  let name = squash(decodeEntities(raw));
  if (!name) return null;
  // "Tree Runner | Allbirds" → "Tree Runner" when the suffix is the store's name.
  const site = siteName ? squash(decodeEntities(siteName)).toLowerCase() : null;
  const parts = name.split(/\s+[|–—]\s+|\s+-\s+/);
  if (parts.length > 1 && site && parts[parts.length - 1].toLowerCase().includes(site)) {
    name = parts.slice(0, -1).join(" - ");
  }
  name = name.replace(/^amazon\.com\s*:\s*/i, "");
  // A title that is only the store's name ("Apple") isn't a product name.
  if (site && name.toLowerCase() === site) return null;
  return name.slice(0, 120).trim() || null;
}

/**
 * Parse prices like 129, "129.00", "$1,299.99", "1.299,00 €", "USD 45".
 * Returns a positive number rounded to cents, or null.
 */
export function parsePrice(raw: unknown): number | null {
  if (typeof raw === "number") return raw > 0 && raw < 10_000_000 ? Math.round(raw * 100) / 100 : null;
  if (typeof raw !== "string") return null;
  let s = raw.replace(/[^\d.,]/g, "");
  if (!/\d/.test(s)) return null;
  const lastComma = s.lastIndexOf(",");
  const lastDot = s.lastIndexOf(".");
  if (lastComma > -1 && lastDot > -1) {
    // Whichever separator comes last is the decimal point.
    s = lastComma > lastDot ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
  } else if (lastComma > -1) {
    const decimals = s.length - lastComma - 1;
    const commas = (s.match(/,/g) || []).length;
    s = commas === 1 && decimals > 0 && decimals <= 2 ? s.replace(",", ".") : s.replace(/,/g, "");
  } else if ((s.match(/\./g) || []).length > 1) {
    // "1.299.000" → thousands separators
    s = s.replace(/\./g, "");
  }
  const n = parseFloat(s);
  return Number.isFinite(n) && n > 0 && n < 10_000_000 ? Math.round(n * 100) / 100 : null;
}

const cleanCurrency = (c: unknown): string | null =>
  typeof c === "string" && /^[A-Za-z]{3}$/.test(c.trim()) ? c.trim().toUpperCase() : null;

/* ---------- a. JSON-LD ---------- */

type Json = null | boolean | number | string | Json[] | { [k: string]: Json };
type JsonObj = { [k: string]: Json };

const isObj = (v: Json | undefined): v is JsonObj => !!v && typeof v === "object" && !Array.isArray(v);

function typesOf(node: JsonObj): string[] {
  const t = node["@type"];
  return (Array.isArray(t) ? t : [t]).filter((x): x is string => typeof x === "string").map((x) => x.replace(/^.*[/#]/, ""));
}

const PRODUCT_TYPES = new Set(["Product", "ProductGroup", "IndividualProduct", "ProductModel", "SomeProducts", "Vehicle"]);

/** Every object in the JSON-LD tree (arrays, @graph, nested values), depth-limited. */
function* walk(node: Json | undefined, depth = 0): Generator<JsonObj> {
  if (depth > 8 || node == null) return;
  if (Array.isArray(node)) {
    for (const n of node) yield* walk(n, depth + 1);
    return;
  }
  if (!isObj(node)) return;
  yield node;
  for (const v of Object.values(node)) if (v && typeof v === "object") yield* walk(v, depth + 1);
}

function priceFromOffers(offers: Json | undefined): { price: number | null; currency: string | null } {
  for (const o of walk(offers)) {
    const spec = o.priceSpecification;
    const candidates: Json[] = [o.price, o.lowPrice, ...(isObj(spec) ? [spec.price] : Array.isArray(spec) ? spec.map((x) => (isObj(x) ? x.price : null)) : [])];
    for (const c of candidates) {
      const price = parsePrice(c as unknown);
      if (price !== null) {
        const cur = cleanCurrency(o.priceCurrency) ?? (isObj(spec) ? cleanCurrency(spec.priceCurrency) : null);
        return { price, currency: cur };
      }
    }
  }
  return { price: null, currency: null };
}

export function fromJsonLd(html: string): Found {
  const blocks = html.match(/<script\b[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>[\s\S]*?<\/script>/gi) ?? [];
  let best: Found = EMPTY;
  for (const block of blocks) {
    const body = block.replace(/^<script\b[^>]*>/i, "").replace(/<\/script>$/i, "").trim();
    let data: Json;
    try {
      data = JSON.parse(body.replace(/^<!--|-->$/g, "")) as Json;
    } catch {
      continue;
    }
    for (const node of walk(data)) {
      if (!typesOf(node).some((t) => PRODUCT_TYPES.has(t))) continue;
      const name = cleanName(node.name);
      let { price, currency } = priceFromOffers(node.offers);
      if (price === null && node.hasVariant) ({ price, currency } = priceFromOffers(node.hasVariant));
      const found: Found = { name, price, currency };
      if (name && price !== null) return found;
      if (!best.name && name) best = found;
    }
  }
  return best;
}

/* ---------- b. Open Graph / meta / microdata ---------- */

function attrs(tag: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of tag.matchAll(/([a-zA-Z_:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g)) {
    out[m[1].toLowerCase()] = decodeEntities(m[2] ?? m[3] ?? m[4] ?? "");
  }
  return out;
}

export function metaTags(html: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const tag of html.match(/<meta\b[^>]*>/gi) ?? []) {
    const a = attrs(tag);
    const key = (a.property || a.name || a.itemprop || "").toLowerCase();
    if (key && a.content != null && !(key in out)) out[key] = a.content;
  }
  return out;
}

export function fromMeta(html: string): Found {
  const m = metaTags(html);
  const site = m["og:site_name"] ?? null;
  const name = cleanName(m["og:title"] ?? m["twitter:title"] ?? null, site);
  let price = parsePrice(m["product:price:amount"] ?? m["og:price:amount"] ?? m["twitter:data1"] ?? m["price"] ?? null);
  let currency = cleanCurrency(m["product:price:currency"] ?? m["og:price:currency"] ?? m["pricecurrency"] ?? null);
  if (price === null) {
    // Microdata on any element: <span itemprop="price" content="129.00">
    const micro = html.match(/<[^>]+itemprop\s*=\s*["']price["'][^>]*>/i);
    if (micro) {
      price = parsePrice(attrs(micro[0]).content ?? null);
      const curTag = html.match(/<[^>]+itemprop\s*=\s*["']priceCurrency["'][^>]*>/i);
      if (curTag) currency = currency ?? cleanCurrency(attrs(curTag[0]).content);
    }
  }
  return { name, price, currency };
}

/* ---------- c. Page text for the AI fallback ---------- */

export function pageTitle(html: string): string {
  const t = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
  return t ? squash(decodeEntities(t[1])).slice(0, 200) : "";
}

export function siteName(html: string): string | null {
  return metaTags(html)["og:site_name"] ?? null;
}

/** "www.amazon.com" → "amazon": used to strip "… - Amazon" from page titles. */
export function storeLabel(url: string): string | null {
  try {
    const parts = new URL(url).hostname.replace(/^www\./, "").split(".");
    return parts.length >= 2 ? parts[parts.length - 2] : parts[0];
  } catch {
    return null;
  }
}

/** The page <title> as a product name (store suffix removed). Used after JSON-LD and meta tags. */
export function fromTitle(html: string, url: string): Found {
  const name = cleanName(pageTitle(html), siteName(html) ?? storeLabel(url));
  return { name, price: null, currency: null };
}

/**
 * Up to `max` characters of visible text for the AI fallback, starting just before the product's
 * name when it can be found. On big stores the first few thousand characters are only navigation.
 */
export function productText(html: string, nameHint: string | null, max = 6000): string {
  const full = visibleText(html, 400_000);
  const probe = nameHint?.slice(0, 40).trim();
  const at = probe ? full.toLowerCase().indexOf(probe.toLowerCase()) : -1;
  const start = at > 300 ? at - 300 : 0;
  return full.slice(start, start + max);
}

/** Human-visible text only: no head, scripts, styles, SVG or comments. */
export function visibleText(html: string, max = 6000): string {
  const text = html
    .replace(/<head\b[\s\S]*?<\/head>/gi, " ")
    .replace(/<(script|style|noscript|template|svg|iframe|canvas|object)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<[^>]+>/g, " ");
  return squash(decodeEntities(text)).slice(0, max);
}

export type AiOptions = {
  apiKey: string;
  model: string;
  url: string;
  title: string;
  text: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
};

/** Ask a fast Fireworks model to pull {name, price} out of page text. Returns EMPTY on any failure. */
export async function fromAi({ apiKey, model, url, title, text, fetchImpl = fetch, timeoutMs = 8000 }: AiOptions): Promise<Found> {
  const page = `Page title: ${title}\n\nPage text:\n${text}`.slice(0, 6000);
  try {
    const res = await fetchImpl("https://api.fireworks.ai/inference/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        temperature: 0,
        max_tokens: 150,
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content:
              'You extract the main product from an online store page. Reply with JSON only: {"name": string|null, "price": number|null, "currency": string|null}. price is the current selling price as a plain number (no symbols). Use null when unsure. Never invent values.',
          },
          { role: "user", content: `URL: ${url}\n${page}` },
        ],
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return EMPTY;
    const data = await res.json();
    const content: string = data?.choices?.[0]?.message?.content ?? "";
    const json = content.match(/\{[\s\S]*\}/)?.[0];
    if (!json) return EMPTY;
    const parsed = JSON.parse(json) as { name?: unknown; price?: unknown; currency?: unknown };
    return { name: cleanName(parsed.name), price: parsePrice(parsed.price), currency: cleanCurrency(parsed.currency) };
  } catch {
    return EMPTY;
  }
}

/* ---------- d. URL slug ---------- */

const SLUG_STOPWORDS = new Set(["dp", "gp", "p", "product", "products", "item", "items", "ip", "shop", "buy", "en", "us", "en-us", "collections", "site", "pd", "prd"]);

/** "/Sony-WH-1000XM5-Headphones/dp/B09..." → "Sony WH 1000XM5 Headphones"; falls back to the hostname. */
export function nameFromUrl(raw: string): string {
  try {
    const url = new URL(raw);
    const segments = url.pathname
      .split("/")
      .map((s) => {
        try {
          return decodeURIComponent(s);
        } catch {
          return s;
        }
      })
      .map((s) => s.replace(/\.(html?|aspx?|php)$/i, ""))
      .filter((s) => s && !SLUG_STOPWORDS.has(s.toLowerCase()));
    const score = (s: string) => (s.match(/[a-z]{2,}/gi) || []).length;
    const best = segments.filter((s) => /[-_+ ]/.test(s) && score(s) >= 2).sort((a, b) => score(b) - score(a))[0];
    if (best) {
      const words = best
        .split(/[-_+ ]+/)
        // drop trailing product ids like "00263850" or "B0CHX1W1XY"
        .filter((w, i, arr) => !(i === arr.length - 1 && /\d/.test(w) && w.length >= 6))
        .filter(Boolean);
      const name = words.map((w) => (/^[a-z]/.test(w) ? w[0].toUpperCase() + w.slice(1) : w)).join(" ");
      if (name.trim()) return name.slice(0, 120);
    }
    return url.hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

/* ---------- blocked-page detection ---------- */

// Specific bot-challenge phrases only. A bare "captcha" also appears on normal pages (reCAPTCHA on login forms).
const CHALLENGE_MARKERS =
  /robot check|are you a human|verify you are (a )?human|unusual traffic from your|automated access to|errors\/validatecaptcha|px-captcha|captcha-delivery\.com|_cf_chl_opt|cf-browser-verification|<title>\s*(access denied|just a moment\.\.\.|attention required)/i;

export const BLOCKING_STATUSES = [401, 403, 429, 503];

export function looksBlocked(status: number, html: string): boolean {
  if (BLOCKING_STATUSES.includes(status)) return true;
  return CHALLENGE_MARKERS.test(html.slice(0, 200_000));
}

/** Fill each missing field from later sources, keeping the first value found. */
export function merge(...sources: Found[]): Found {
  const out: Found = { ...EMPTY };
  for (const s of sources) {
    if (!out.name && s.name) out.name = s.name;
    if (out.price === null && s.price !== null) {
      out.price = s.price;
      out.currency = s.currency;
    }
  }
  return out;
}
