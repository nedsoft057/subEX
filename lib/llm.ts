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
  return names[0];
}

/** Resolve (once) which model to call. */
export async function resolveModel(force = false): Promise<string> {
  if (resolved && !force) return resolved;
  if (!force && process.env.GEMINI_MODEL && !resolved) {
    resolved = process.env.GEMINI_MODEL;
    return resolved;
  }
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

  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? 30000);
  try {
    let swapped = false;
    for (let attempt = 0; attempt < 5; attempt++) {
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
        swapped = true;
        model = await resolveModel(true);
        continue;
      }
      if (res.status === 400 && thinking && /thinking/i.test(errText)) {
        thinking = false; // model does not accept this thinking option
        continue;
      }
      if (res.status === 429 || res.status >= 500) {
        await new Promise((r) => setTimeout(r, 900 * (attempt + 1)));
        continue;
      }
      throw new Error(`Gemini ${res.status} (${model}): ${errText.slice(0, 200)}`);
    }
    throw new Error("Gemini is rate limiting this key, try again in a minute");
  } finally {
    clearTimeout(t);
  }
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

let verified: { model: string; at: number } | null = null;

/** Cheap check that the key works and which model answers. Cached for 10 minutes per instance. */
export async function checkGemini(): Promise<{ model: string | null; error: string | null }> {
  if (!geminiReady()) return { model: null, error: null };
  if (verified && Date.now() - verified.at < 600_000) return { model: verified.model, error: null };
  try {
    await gemini("Reply with the single word OK.", { timeoutMs: 15000 });
    verified = { model: geminiModel(), at: Date.now() };
    return { model: verified.model, error: null };
  } catch (e) {
    return { model: null, error: String((e as Error).message || e).slice(0, 220) };
  }
}
