// Minimal Claude Messages API client: no SDK, retries on 429/5xx, returns parsed JSON.

export const MODEL = () => process.env.ANTHROPIC_MODEL || "claude-sonnet-5-5";
const BASE = () => (process.env.ANTHROPIC_BASE_URL || "https://api.anthropic.com").replace(/\/$/, "");

/**
 * @param {{system?: string, prompt: string, maxTokens?: number}} req
 * @param {{fetch?: typeof fetch, apiKey?: string, retries?: number, sleep?: (ms:number)=>Promise<void>}} [deps]
 * @returns {Promise<{json: any, usage: object, model: string}>}
 */
export async function askClaudeJSON({ system, prompt, maxTokens = 8000 }, deps = {}) {
  const { fetch: f = globalThis.fetch, apiKey = process.env.ANTHROPIC_API_KEY, retries = 3, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = deps;
  if (!apiKey) throw new Error("ANTHROPIC_API_KEY is not set");
  const body = JSON.stringify({ model: MODEL(), max_tokens: maxTokens, ...(system ? { system } : {}), messages: [{ role: "user", content: prompt }] });
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const r = await f(BASE() + "/v1/messages", { method: "POST", headers: { "content-type": "application/json", "x-api-key": apiKey, "anthropic-version": "2023-06-01" }, body });
    if (r.ok) {
      const data = await r.json();
      const text = (data.content || []).filter((c) => c.type === "text").map((c) => c.text).join("");
      return { json: parseJSON(text), usage: data.usage || {}, model: data.model || MODEL() };
    }
    const detail = await r.text().catch(() => "");
    lastErr = new Error(`Claude API ${r.status}: ${detail.slice(0, 300)}`);
    if (r.status !== 429 && r.status < 500) throw lastErr;
    const wait = Number(r.headers?.get?.("retry-after")) * 1000 || 1000 * 2 ** attempt;
    if (attempt < retries) await sleep(wait);
  }
  throw lastErr;
}

/** Pull the first JSON object out of a model reply (tolerates ```json fences and stray prose). */
export function parseJSON(text) {
  const s = String(text || "").replace(/^```(?:json)?\s*|\s*```$/g, "");
  try { return JSON.parse(s); } catch { /* fall through */ }
  const start = s.indexOf("{");
  if (start < 0) throw new Error("Model reply had no JSON object");
  let depth = 0, inStr = false, escNext = false;
  for (let i = start; i < s.length; i++) {
    const c = s[i];
    if (inStr) { if (escNext) escNext = false; else if (c === "\\") escNext = true; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true;
    else if (c === "{") depth++;
    else if (c === "}" && --depth === 0) return JSON.parse(s.slice(start, i + 1));
  }
  throw new Error("Model reply had an unterminated JSON object");
}
