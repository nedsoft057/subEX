// Minimal Gemini REST client. No SDK so it stays light on Termux and Vercel.
//
// Google retires model names often (gemini-2.5-flash was closed to new keys in
// 2026), so the model is resolved at runtime: GEMINI_MODEL if it works,
// otherwise the newest stable Flash model this key is allowed to call.

const BASE = "https://generativelanguage.googleapis.com/v1beta";
let resolved: string | null = null;
let discovering: Promise<string> | null = null;

export function geminiReady() {
  return Boolean(process.env.GEMINI_API_KEY);
}

/** Best known model name right now (sync, for display). */
export function geminiModel() {
  return resolved || process.env.GEMINI_MODEL || "auto";
}

function version(name: string) {
  const m = name.match(/gemini-(\d+)(?:\.(\d+))?/);
  return m ? Number(m[1]) * 100 + Number(m[2] || 0) : 0;
}

let ranked: string[] = [];
export const lastModels = () => ranked;
const blocked = new Set<string>(); // models that refused this key (retired / not for new users)
let coolUntil = 0; // after a rate limit, skip AI for a short while instead of hammering

export class RateLimitError extends Error {}

export function aiCoolingDown() {
  return Date.now() < coolUntil;
}

async function discover(): Promise<string> {
  const key = process.env.GEMINI_API_KEY!;
  const res = await fetch(`${BASE}/models?pageSize=1000&key=${key}`, { cache: "no-store" });
  if (!res.ok) throw new Error(`Gemini model list ${res.status}: ${(await res.text()).slice(0, 160)}`);
  const j = (await res.json()) as { models?: { name: string; supportedGenerationMethods?: string[] }[] };
  const names = (j.models || [])
    .filter((m) => m.supportedGenerationMethods?.includes("generateContent"))
    .map((m) => m.name.replace(/^models\//, ""))
    .filter((n) => /^gemini-[\d.]+-flash/.test(n) && !/(tts|live|image|audio|transcribe|translate|embedding|robotics|computer)/.test(n));
  const rank = (n: string) =>
    version(n) * 10 + (/-flash$/.test(n) ? 3 : /-flash-latest$/.test(n) ? 2 : /-lite$/.test(n) ? 1 : 0); // prefer stable full Flash
  names.sort((a, b) => rank(b) - rank(a));
  if (!names.length) throw new Error("No Gemini Flash model is available to this API key");
  ranked = names.filter((n) => !blocked.has(n));
  if (!ranked.length) throw new Error("No usable Gemini Flash model for this API key");
  const env = process.env.GEMINI_MODEL;
  return env && ranked.includes(env) ? env : ranked[0];
}

/** Resolve (once) which model to call. */
export async function resolveModel(force = false): Promise<string> {
  if (resolved && !force) return resolved;
  if (!discovering) discovering = discover().finally(() => (discovering = null));
  resolved = await discovering;
  return resolved;
}

type GenOpts = { system?: string; json?: boolean; schema?: unknown; temperature?: number; timeoutMs?: number };

function retired(status: number, text: string) {
  return status === 404 || (status === 400 && /(not found|no longer available|not supported|deprecated|unknown model)/i.test(text));
}

export async function gemini(prompt: string, opts: GenOpts = {}): Promise<string> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error("GEMINI_API_KEY not set");
  let model = await resolveModel();
  let thinking = true;

  const build = () => {
    const thinkingConfig = !thinking
      ? undefined
      : /gemini-2\.5-flash/.test(model)
        ? { thinkingBudget: 0 }
        : /gemini-[3-9]/.test(model)
          ? { thinkingLevel: "low" }
          : undefined;
    const body: Record<string, unknown> = {
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: opts.temperature ?? 0,
        ...(opts.json ? { responseMimeType: "application/json" } : {}),
        ...(opts.schema ? { responseSchema: opts.schema } : {}),
        ...(thinkingConfig ? { thinkingConfig } : {}),
      },
    };
    if (opts.system) body.systemInstruction = { parts: [{ text: opts.system }] };
    return body;
  };

  const left = aiDeadline ? aiDeadline - Date.now() : Infinity;
  if (left < 4000) throw new Error("Out of time for AI on this run, using rules");
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), Math.min(opts.timeoutMs ?? 30000, left));
  try {
    let swapped = false;
    const triedModels: string[] = [];
    if (aiCoolingDown()) throw new RateLimitError("Gemini free-tier limit reached for now, using rules for this run");
    for (let attempt = 0; attempt < 6; attempt++) {
      const res = await fetch(`${BASE}/models/${model}:generateContent?key=${key}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(build()),
        signal: ctrl.signal,
      });
      if (res.ok) {
        const j = (await res.json()) as { candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] } }[] };
        const text = j.candidates?.[0]?.content?.parts?.filter((p) => !p.thought).map((p) => p.text || "").join("") || "";
        if (!text) throw new Error("Gemini returned no text");
        return text;
      }
      const errText = await res.text();
      if (retired(res.status, errText) && !swapped) {
        // configured model is gone: find one this key can use and retry once
        blocked.add(model);
        swapped = blocked.size >= 3; // try up to three models before giving up
        model = await resolveModel(true);
        continue;
      }
      if (res.status === 400 && thinking && /thinking/i.test(errText)) {
        thinking = false; // model does not accept this thinking option
        continue;
      }
      if (res.status === 429 || res.status >= 500) {
        // busy or rate limited: move to the next Flash model (separate capacity and quota) before giving up
        const next = ranked.find((m) => m !== model && !triedModels.includes(m));
        if (next && triedModels.length < 3) {
          triedModels.push(model);
          model = next;
          continue;
        }
        if (attempt < 2) {
          await new Promise((r) => setTimeout(r, 1500));
          continue;
        }
        if (res.status === 429) coolUntil = Date.now() + 60_000;
        throw new RateLimitError(res.status === 429 ? "Gemini free-tier limit reached for now" : "Gemini is busy right now");
      }
      throw new Error(`Gemini ${res.status} (${model}): ${errText.slice(0, 200)}`);
    }
    throw new Error("Gemini did not answer, using rules for this run");
  } catch (e) {
    if ((e as Error).name === "AbortError") throw new Error("Gemini took too long, using rules for this run");
    throw e;
  } finally {
    clearTimeout(t);
  }
}

// One shared clock per request so AI work (vendors + emails, run side by side)
// always ends in time for Vercel's 60s function limit.
let aiDeadline = 0;
export function setAiDeadline(ts: number) {
  aiDeadline = ts;
}

// Run async jobs with a concurrency cap (free-tier rate limits).
export async function pool<T, R>(items: T[], limit: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) {
      const idx = i++;
      out[idx] = await fn(items[idx]);
    }
  });
  await Promise.all(workers);
  return out;
}

/** Checks the key by listing models (does not use generation quota). */
export async function checkGemini(): Promise<{ model: string | null; error: string | null }> {
  if (!geminiReady()) return { model: null, error: null };
  try {
    const m = await resolveModel();
    return { model: m, error: aiCoolingDown() ? "Free-tier limit reached, back in a minute" : null };
  } catch (e) {
    return { model: null, error: String((e as Error).message || e).slice(0, 220) };
  }
}
