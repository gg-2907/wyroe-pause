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
