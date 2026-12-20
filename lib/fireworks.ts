// Server-only Fireworks client shared by both models.
// The API key is read from the environment and never sent to the browser.

const FIREWORKS_URL = "https://api.fireworks.ai/inference/v1/chat/completions";

/**
 * Model A reads cart screenshots (vision). Model B writes the coach's nudge (fast text).
 * Both were picked from Fireworks' serverless catalog; override with env vars.
 */
export const VISION_MODEL = process.env.FIREWORKS_VISION_MODEL || "accounts/fireworks/models/glm-5p3-flash";
export const TEXT_MODEL =
  process.env.FIREWORKS_TEXT_MODEL || process.env.FIREWORKS_MODEL || "accounts/fireworks/models/deepseek-v4p1-flash-1214";

export const fireworksKey = () => process.env.FIREWORKS_API_KEY || null;

type TextPart = { type: "text"; text: string };
type ImagePart = { type: "image_url"; image_url: { url: string } };
export type ChatMessage =
  | { role: "system" | "assistant"; content: string }
  | { role: "user"; content: string | (TextPart | ImagePart)[] };

export class FireworksError extends Error {
  constructor(
    message: string,
    public status?: number,
  ) {
    super(message);
  }
}

/** Some newer models think out loud first. Keep only the final answer. */
export function stripThinking(text: string): string {
  return text.replace(/<think>[\s\S]*?<\/think>/gi, "").replace(/^[\s\S]*<\/think>/i, "").trim();
}

export async function chat({
  model,
  messages,
  maxTokens,
  temperature = 0.2,
  timeoutMs = 20_000,
  fetchImpl = fetch,
}: {
  model: string;
  messages: ChatMessage[];
  maxTokens: number;
  temperature?: number;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}): Promise<string> {
  const key = fireworksKey();
  if (!key) throw new FireworksError("FIREWORKS_API_KEY is not set");
  const res = await fetchImpl(FIREWORKS_URL, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model, messages, max_tokens: maxTokens, temperature }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    // Log the status and Fireworks' error text only, never the request (it may contain the image).
    const detail = (await res.text().catch(() => "")).slice(0, 300);
    throw new FireworksError(`Fireworks ${res.status}: ${detail}`, res.status);
  }
  const data = await res.json();
  const content: unknown = data?.choices?.[0]?.message?.content;
  if (typeof content !== "string" || !content.trim()) throw new FireworksError("Empty response");
  return stripThinking(content);
}

/** Strips <think>…</think> across streamed chunks without leaking partial tags. */
class ThinkStripper {
  private buf = "";
  private inThink = false;

  push(chunk: string): string {
    this.buf += chunk;
    let out = "";
    while (this.buf) {
      if (this.inThink) {
        const end = this.buf.indexOf("</think>");
        if (end === -1) {
          this.buf = this.buf.slice(-8); // keep a tail in case the tag is split across chunks
          break;
        }
        this.buf = this.buf.slice(end + 8);
        this.inThink = false;
      } else {
        const start = this.buf.indexOf("<think>");
        if (start === -1) {
          const hold = Math.min(6, this.buf.length); // could be the start of "<think>"
          out += this.buf.slice(0, this.buf.length - hold);
          this.buf = this.buf.slice(this.buf.length - hold);
          break;
        }
        out += this.buf.slice(0, start);
        this.buf = this.buf.slice(start + 7);
        this.inThink = true;
      }
    }
    return out;
  }

  flush(): string {
    const rest = this.inThink ? "" : this.buf;
    this.buf = "";
    return rest;
  }
}

/**
 * Open a streaming chat completion (OpenAI-compatible SSE from Fireworks).
 * Throws before returning if the request itself fails, so callers can fall back cleanly.
 */
export async function openChatStream({
  model,
  messages,
  maxTokens,
  temperature = 0.7,
  timeoutMs = 10_000,
  fetchImpl = fetch,
}: {
  model: string;
  messages: ChatMessage[];
  maxTokens: number;
  temperature?: number;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}): Promise<{ deltas: AsyncGenerator<string> }> {
  const key = fireworksKey();
  if (!key) throw new FireworksError("FIREWORKS_API_KEY is not set");
  const res = await fetchImpl(FIREWORKS_URL, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", Accept: "text/event-stream" },
    body: JSON.stringify({ model, messages, max_tokens: maxTokens, temperature, stream: true }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok || !res.body) {
    // Log the status and Fireworks' error text only, never the request.
    const detail = (await res.text().catch(() => "")).slice(0, 300);
    throw new FireworksError(`Fireworks ${res.status}: ${detail}`, res.status);
  }
  const body = res.body;

  async function* deltas(): AsyncGenerator<string> {
    const reader = body.getReader();
    const decoder = new TextDecoder();
    const think = new ThinkStripper();
    let buf = "";
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        let nl: number;
        while ((nl = buf.indexOf("\n")) !== -1) {
          const line = buf.slice(0, nl).trim();
          buf = buf.slice(nl + 1);
          if (!line.startsWith("data:")) continue;
          const payload = line.slice(5).trim();
          if (!payload || payload === "[DONE]") continue;
          try {
            const json = JSON.parse(payload);
            const piece: unknown = json?.choices?.[0]?.delta?.content;
            if (typeof piece === "string" && piece) {
              const out = think.push(piece);
              if (out) yield out;
            }
          } catch {
            // ignore keep-alive or malformed lines
          }
        }
      }
      const tail = think.flush();
      if (tail) yield tail;
    } finally {
      reader.releaseLock();
      await body.cancel().catch(() => {});
    }
  }

  return { deltas: deltas() };
}
