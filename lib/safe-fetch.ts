// Server-only: fetch a public web page's HTML with SSRF protection.
//
// - Only http/https, default ports, no credentials in the URL.
// - localhost / *.local / *.internal names are refused.
// - Every resolved IP is checked *at connect time* (custom DNS lookup), so private, loopback,
//   link-local, CGNAT, multicast and metadata addresses are blocked even via DNS rebinding.
// - Redirects are followed manually (max 5) and every hop is re-checked.
// - 8 s overall deadline, 2 MB cap (counted after decompression), HTML only.
// - The body is returned as text. Nothing is executed.

import dns from "node:dns";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import zlib from "node:zlib";

export class FetchError extends Error {
  constructor(
    public code: "invalid_url" | "blocked_address" | "timeout" | "too_large" | "not_html" | "too_many_redirects" | "network",
    message: string,
    /** Underlying system error code for network failures, e.g. ENOTFOUND or ECONNRESET. */
    public sysCode?: string,
  ) {
    super(message);
  }
}

// Two separate lists: Node's BlockList also tests IPv4 addresses against IPv6 rules (as ::ffff:a.b.c.d),
// so a single list containing ::ffff:0:0/96 would block every IPv4 address.
const blocked4 = new net.BlockList();
const blocked6 = new net.BlockList();
for (const [net4, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10], // CGNAT
  ["127.0.0.0", 8],
  ["169.254.0.0", 16], // link-local, incl. cloud metadata 169.254.169.254
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4], // multicast
  ["240.0.0.0", 4], // reserved + broadcast
] as const) {
  blocked4.addSubnet(net4, prefix, "ipv4");
}
for (const [net6, prefix] of [
  ["::", 128],
  ["::1", 128],
  ["::ffff:0:0", 96], // IPv4-mapped: never needed for public sites
  ["64:ff9b::", 96], // NAT64
  ["100::", 64],
  ["2001:db8::", 32],
  ["fc00::", 7], // unique local
  ["fe80::", 10], // link-local
  ["ff00::", 8], // multicast
] as const) {
  blocked6.addSubnet(net6, prefix, "ipv6");
}

export function isPrivateAddress(ip: string): boolean {
  const kind = net.isIP(ip);
  if (kind === 4) return blocked4.check(ip, "ipv4");
  if (kind === 6) {
    // IPv4-mapped / NAT64 forms are never needed for public sites. Refuse them outright.
    if (/^(::ffff:|64:ff9b::)/i.test(ip)) return true;
    return blocked6.check(ip, "ipv6");
  }
  return true; // not an IP at all → treat as unsafe
}

const BLOCKED_NAMES = /(^|\.)(localhost|local|internal|intranet|lan|home\.arpa)$/i;

/** Validate a user-supplied URL. Throws FetchError("invalid_url" | "blocked_address"). */
export function checkUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new FetchError("invalid_url", "That doesn't look like a link.");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new FetchError("invalid_url", "Only http and https links are supported.");
  if (url.username || url.password) throw new FetchError("invalid_url", "Links with a username or password aren't supported.");
  if (url.port && url.port !== "80" && url.port !== "443") throw new FetchError("blocked_address", "Links on unusual ports aren't supported.");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (!host || BLOCKED_NAMES.test(host) || !host.includes(".") && !net.isIP(host)) {
    throw new FetchError("blocked_address", "That link points to a private address.");
  }
  if (net.isIP(host) && isPrivateAddress(host)) throw new FetchError("blocked_address", "That link points to a private address.");
  return url;
}

/** DNS lookup that refuses to connect to any private address (checked at connect time). */
const guardedLookup = ((hostname: string, options: dns.LookupOptions, callback: (...args: unknown[]) => void) => {
  dns.lookup(hostname, { all: true, verbatim: true }, (err, addresses) => {
    if (err) return callback(err);
    const list = addresses as dns.LookupAddress[];
    if (!list.length || list.some((a) => isPrivateAddress(a.address))) {
      return callback(Object.assign(new Error("Blocked private address"), { code: "EBLOCKED" }));
    }
    if (options?.all) return callback(null, list);
    callback(null, list[0].address, list[0].family);
  });
}) as unknown as net.LookupFunction;

// Identify honestly as a link-preview client. We don't disguise ourselves as a browser or try to get past bot
// protection: stores that refuse automated reads get a friendly "please type the price" message instead.
const HEADERS = {
  "User-Agent": "Mozilla/5.0 (compatible; LinkPreview/1.0)",
  Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5",
  "Accept-Language": "en-US,en;q=0.9",
  "Accept-Encoding": "gzip, deflate, br",
};

type Hop = { status: number; location?: string; html?: string; setCookie: string[] };

function requestOnce(url: URL, deadline: number, maxBytes: number, cookie: string): Promise<Hop> {
  return new Promise((resolve, reject) => {
    const remaining = deadline - Date.now();
    if (remaining <= 0) return reject(new FetchError("timeout", "The store took too long to answer."));
    const mod = url.protocol === "https:" ? https : http;
    let settled = false;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn();
    };

    const req = mod.request(
      url,
      { method: "GET", headers: cookie ? { ...HEADERS, Cookie: cookie } : HEADERS, lookup: guardedLookup, agent: false },
      (res) => {
        const status = res.statusCode ?? 0;
        const raw = res.headers["set-cookie"];
        const setCookie = Array.isArray(raw) ? raw : raw ? [raw] : [];
        if (status >= 300 && status < 400 && res.headers.location) {
          res.resume();
          return finish(() => resolve({ status, location: res.headers.location, setCookie }));
        }
        const type = String(res.headers["content-type"] ?? "");
        if (type && !/text\/html|application\/xhtml\+xml/i.test(type)) {
          res.resume();
          req.destroy();
          return finish(() => reject(new FetchError("not_html", "That link isn't a web page.")));
        }

        const encoding = String(res.headers["content-encoding"] ?? "").toLowerCase();
        const stream =
          encoding === "gzip" || encoding === "x-gzip"
            ? res.pipe(zlib.createGunzip())
            : encoding === "deflate"
              ? res.pipe(zlib.createInflate())
              : encoding === "br"
                ? res.pipe(zlib.createBrotliDecompress())
                : res;

        const chunks: Buffer[] = [];
        let size = 0;
        const charset = /charset=([\w-]+)/i.exec(type)?.[1]?.toLowerCase() ?? "utf-8";
        const decode = () => {
          const buf = Buffer.concat(chunks);
          try {
            return new TextDecoder(charset, { fatal: false }).decode(buf);
          } catch {
            return buf.toString("utf8");
          }
        };
        stream.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size > maxBytes) {
            // Keep what fits (product metadata lives near the top) and stop reading.
            chunks.push(chunk.subarray(0, chunk.length - (size - maxBytes)));
            req.destroy();
            finish(() => resolve({ status, html: decode(), setCookie }));
            return;
          }
          chunks.push(chunk);
        });
        stream.on("end", () => finish(() => resolve({ status, html: decode(), setCookie })));
        stream.on("error", (e: Error) => finish(() => reject(new FetchError("network", e.message))));
      },
    );

    const timer = setTimeout(() => {
      req.destroy();
      finish(() => reject(new FetchError("timeout", "The store took too long to answer.")));
    }, remaining);

    req.on("error", (e: NodeJS.ErrnoException) => {
      finish(() =>
        reject(
          e.code === "EBLOCKED"
            ? new FetchError("blocked_address", "That link points to a private address.")
            : new FetchError("network", e.message, e.code),
        ),
      );
    });
    req.end();
  });
}

export type Page = { status: number; html: string; finalUrl: string };

export async function safeFetchHtml(raw: string, { timeoutMs = 8000, maxBytes = 2 * 1024 * 1024, maxRedirects = 5 } = {}): Promise<Page> {
  const deadline = Date.now() + timeoutMs;
  let url = checkUrl(raw);
  const jar = new Map<string, string>();
  for (let hop = 0; hop <= maxRedirects; hop++) {
    const cookie = [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
    const res = await requestOnce(url, deadline, maxBytes, cookie);
    for (const c of res.setCookie) {
      const [pair] = c.split(";");
      const eq = pair.indexOf("=");
      if (eq > 0) jar.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim());
    }
    if (res.location) {
      url = checkUrl(new URL(res.location, url).toString());
      continue;
    }
    return { status: res.status, html: res.html ?? "", finalUrl: url.toString() };
  }
  throw new FetchError("too_many_redirects", "That link redirects too many times.");
}
