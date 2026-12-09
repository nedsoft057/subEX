import type { FxInfo } from "./types";

let cache: { at: number; info: FxInfo } | null = null;

// Free, keyless mid-market rates. Falls back to an env rate so the app never breaks.
export async function getFx(): Promise<FxInfo> {
  if (cache && Date.now() - cache.at < 60 * 60 * 1000) return cache.info;
  const fallback = Number(process.env.FX_FALLBACK_NGN_PER_USD || 1500);
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 4000);
    const res = await fetch("https://open.er-api.com/v6/latest/USD", { signal: ctrl.signal, cache: "no-store" });
    clearTimeout(t);
    if (!res.ok) throw new Error(String(res.status));
    const j = (await res.json()) as { rates: Record<string, number>; time_last_update_utc?: string };
    if (!j.rates?.NGN) throw new Error("no NGN rate");
    const info: FxInfo = {
      ngnPerUsd: j.rates.NGN,
      rates: j.rates,
      source: "open.er-api.com (mid-market)",
      asOf: j.time_last_update_utc || new Date().toUTCString(),
    };
    cache = { at: Date.now(), info };
    return info;
  } catch {
    return {
      ngnPerUsd: fallback,
      rates: { USD: 1, NGN: fallback, EUR: 0.92, GBP: 0.79 },
      source: "fallback rate (live FX unreachable)",
      asOf: new Date().toUTCString(),
    };
  }
}

// Convert using USD as the pivot. rates[X] = units of X per 1 USD.
export function convert(amount: number, from: string, to: string, fx: FxInfo): number | null {
  if (from === to) return amount;
  const rf = fx.rates[from];
  const rt = fx.rates[to];
  if (!rf || !rt) return null;
  return (amount / rf) * rt;
}

export function toMonthly(amount: number, cycle: string): number {
  if (cycle === "yearly") return amount / 12;
  if (cycle === "weekly") return (amount * 52) / 12;
  return amount;
}
