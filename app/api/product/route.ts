// Server-only: read a product page and return its name and price.
// Order: JSON-LD → Open Graph / meta / microdata → Fireworks model (page title + visible text) → URL slug.
// The Fireworks key is read from the environment here and never sent to the browser.

import { BLOCKING_STATUSES, type Found, fromAi, fromJsonLd, fromMeta, fromTitle, looksBlocked, merge, nameFromUrl, pageTitle, productText } from "@/lib/product";
import { FetchError, checkUrl, safeFetchHtml } from "@/lib/safe-fetch";

const DEFAULT_MODEL = "accounts/fireworks/models/llama-v3p1-8b-instruct";

export type ProductResponse = {
  name: string | null;
  price: number | null;
  currency: string | null;
  /** Where each value came from. */
  source: { name: Source | null; price: Source | null };
  blocked: boolean;
  /** Friendly text for the user when something couldn't be read. */
  message: string | null;
};
type Source = "jsonld" | "meta" | "title" | "ai" | "url";

const BLOCKED_MESSAGE = "This store blocks automatic reading. Please type the price.";

function sourceOf(field: "name" | "price", steps: [Source, Found][]): Source | null {
  for (const [src, f] of steps) if (field === "name" ? f.name : f.price !== null) return src;
  return null;
}

export async function POST(request: Request) {
  let raw = "";
  try {
    raw = String((await request.json())?.url ?? "");
  } catch {
    // fall through
  }

  try {
    checkUrl(raw);
  } catch (e) {
    const err = e as FetchError;
    return Response.json({ error: err.code, message: err.message }, { status: 400 });
  }

  const slugName = nameFromUrl(raw);
  const respond = (found: Found, steps: [Source, Found][], blocked: boolean, message: string | null) => {
    const withSlug = merge(found, { name: slugName || null, price: null, currency: null });
    const body: ProductResponse = {
      name: withSlug.name,
      price: withSlug.price,
      currency: withSlug.currency,
      source: {
        name: sourceOf("name", [...steps, ["url", { name: slugName || null, price: null, currency: null }]]),
        price: sourceOf("price", steps),
      },
      blocked,
      message,
    };
    return Response.json(body);
  };

  let page;
  try {
    page = await safeFetchHtml(raw);
  } catch (e) {
    const err = e as FetchError;
    if (err.code === "blocked_address" || err.code === "invalid_url") {
      return Response.json({ error: err.code, message: err.message }, { status: 400 });
    }
    const noSuchSite = err.code === "network" && (err.sysCode === "ENOTFOUND" || err.sysCode === "EAI_AGAIN");
    // Otherwise a reset / refused / TLS-dropped connection is how some stores turn away automated reads.
    const blocked = err.code === "network" && !noSuchSite;
    const message = noSuchSite
      ? "Couldn't find that website. Check the link, or type the name and price."
      : err.code === "timeout"
        ? "The store took too long to answer. Please type the price."
        : err.code === "not_html"
          ? "That link isn't a product page. Please type the name and price."
          : BLOCKED_MESSAGE;
    return respond({ name: null, price: null, currency: null }, [], blocked, message);
  }

  if (BLOCKING_STATUSES.includes(page.status)) {
    return respond({ name: null, price: null, currency: null }, [], true, BLOCKED_MESSAGE);
  }
  if (page.status >= 400) {
    // An error page's title ("Product not found") is not a product name.
    const message = page.status === 404 ? "That product page wasn't found. Please type the name and price." : "Couldn't read this page. Please type the price.";
    return respond({ name: null, price: null, currency: null }, [], false, message);
  }

  const jsonld = fromJsonLd(page.html);
  const meta = fromMeta(page.html);
  const steps: [Source, Found][] = [
    ["jsonld", jsonld],
    ["meta", meta],
  ];
  let found = merge(jsonld, meta);

  // A challenge page has no real product data. Don't send it to the model.
  if ((!found.name || found.price === null) && looksBlocked(page.status, page.html)) {
    return respond(found, steps, true, BLOCKED_MESSAGE);
  }

  // Part of the meta step: the page <title> is a decent name when no tag carried one.
  if (!found.name) {
    const title = fromTitle(page.html, page.finalUrl);
    steps.push(["title", title]);
    found = merge(found, title);
  }

  const apiKey = process.env.FIREWORKS_API_KEY;
  if ((!found.name || found.price === null) && apiKey) {
    const ai = await fromAi({
      apiKey,
      model: process.env.FIREWORKS_EXTRACT_MODEL || process.env.FIREWORKS_MODEL || DEFAULT_MODEL,
      url: page.finalUrl,
      title: pageTitle(page.html),
      text: productText(page.html, found.name),
    });
    steps.push(["ai", ai]);
    found = merge(found, ai);
  }

  const message = found.price === null ? "Couldn't find the price on this page. Please type it." : null;
  return respond(found, steps, false, message);
}
