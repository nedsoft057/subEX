// Shared eval logic: used by `npm run eval` (writes results.json) and by
// /api/eval (the "Run the AI eval now" button on /testing).
import casesJson from "../data/eval/cases.json";
import descJson from "../data/eval/descriptors.json";
import type { Extracted, ExtractedEmail, FxInfo, RawEmail, Status } from "./types";
import { extractAll, extractWithRules } from "./extract";
import { vendorScore } from "./fuzzy";
import { reconcile } from "./reconcile";
import { demoStreams } from "./demo-bank";
import { geminiModel } from "./llm";
import { identifyWithRules, identifyVendors } from "./vendors";

export const FIELDS_LIST = ["kind", "vendor", "amount", "currency", "cycle"] as const;

type Gold = Partial<Extracted> & { vendor_alts?: string[] };
type Case = { id: string; tag: string; email: RawEmail; expected: Gold };
const cases = casesJson as unknown as Case[];

const FIELDS = ["kind", "vendor", "amount", "currency", "cycle"] as const;

function score(got: Extracted, exp: Gold) {
  const vendorOk = () => {
    if (!exp.vendor) return true;
    if (!got.vendor) return false;
    return [exp.vendor, ...(exp.vendor_alts || [])].some((v) => vendorScore(v, got.vendor!) >= 85);
  };
  const sub = exp.kind !== "not_subscription";
  return {
    kind: got.kind === exp.kind,
    vendor: vendorOk(),
    amount: !sub || (got.amount != null && exp.amount != null && Math.abs(got.amount - exp.amount) < 0.011),
    currency: !sub || got.currency === exp.currency,
    cycle: !sub || got.cycle === exp.cycle,
  };
}

const want: Record<string, Status> = {
  netflix: "matched", spotify: "matched", openai: "matched", chatgpt: "matched", adobe: "price_hike",
  canva: "trial_converted", notion: "missed_payment", medium: "receipt_only", "apple.com": "ghost_charge", showmax: "ghost_charge",
};

export async function runExtractEval(name: "rules" | "gemini") {
  type Row = { id: string; tag: string; subject: string; expected: Gold; got: Extracted; score: ReturnType<typeof score>; allOk: boolean; ms: number; error?: string };
  const rows: Row[] = [];
  const batch = name === "gemini" ? await extractAll(cases.map((c) => c.email)) : [];
  for (const c of cases) {
    let got: Extracted;
    let error: string | undefined;
    const t = Date.now();
    try {
      if (name === "gemini") {
        const b = batch.find((x) => x.email.id === c.email.id)!;
        if (b.extractor !== "gemini") throw new Error(b.error || "fell back to rules");
        got = b.data;
      } else got = extractWithRules(c.email);
    } catch (e) {
      error = String(e).slice(0, 200);
      got = { kind: "not_subscription", vendor: null, plan: null, amount: null, currency: null, cycle: "unknown", charge_date: null, next_date: null, evidence: null, confidence: 0 };
    }
    const s = score(got, c.expected);
    rows.push({ id: c.id, tag: c.tag, subject: c.email.subject, expected: c.expected, got, score: s, allOk: Object.values(s).every(Boolean), ms: Date.now() - t, error });
    
  }
  

  const field = Object.fromEntries(FIELDS.map((f) => [f, rows.filter((r) => r.score[f]).length / rows.length]));

  // End to end: feed this extractor's output for the demo inbox into the engine.
  const fx: FxInfo = { ngnPerUsd: 1500, rates: { USD: 1, NGN: 1500, GBP: 0.79, EUR: 0.92 }, source: "eval", asOf: "eval" };
  const demo: ExtractedEmail[] = rows
    .filter((r) => r.tag === "demo")
    .map((r) => ({ email: cases.find((c) => c.id === r.id)!.email, data: r.got, extractor: name }));
  const items = reconcile(demo, demoStreams(fx), fx, 0.06, "2026-12-09");
  const verdicts = items.map((i) => {
    const k = Object.keys(want).find((k) => i.name.toLowerCase().includes(k));
    return { name: i.name, status: i.status, expected: k ? want[k] : "none", ok: k ? want[k] === i.status : false };
  });

  return {
    extractor: name,
    model: name === "gemini" ? geminiModel() : null,
    n: rows.length,
    fullyCorrect: rows.filter((r) => r.allOk).length,
    field,
    avgMs: Math.round(rows.reduce((s, r) => s + r.ms, 0) / rows.length),
    endToEnd: { correct: verdicts.filter((v) => v.ok).length, total: verdicts.length, verdicts },
    rows,
  };
}

type DCase = { descriptor: string; vendor: string | null; vendor_alts: string[]; subscription: boolean };
const dcases = descJson as unknown as DCase[];

export async function runVendorEval(name: "rules" | "gemini") {
  const ids = name === "rules" ? new Map(dcases.map((c) => [c.descriptor, identifyWithRules(c.descriptor)])) : (await identifyVendors(dcases.map((c) => c.descriptor))).ids;
  const rows = dcases.map((c) => {
    const got = ids.get(c.descriptor)!;
    const vendorOk = c.vendor === null ? got.vendor === null : !!got.vendor && [c.vendor, ...c.vendor_alts].some((v) => vendorScore(v, got.vendor!) >= 85);
    const subOk = got.likelySubscription === c.subscription;
    return { descriptor: c.descriptor, expected: c.vendor, expectedSub: c.subscription, got: got.vendor, gotSub: got.likelySubscription, why: got.why, by: got.by, vendorOk, subOk };
  });
  
  return { extractor: name, n: rows.length, vendorCorrect: rows.filter((r) => r.vendorOk).length, subCorrect: rows.filter((r) => r.subOk).length, rows };
}

