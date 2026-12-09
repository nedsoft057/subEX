// Scores the extractors against 26 hand-labelled emails and checks what the
// reconciliation engine concludes with each one. Writes data/eval/results.json,
// which the /testing page renders.
//
//   npm run eval                 rules baseline only
//   GEMINI_API_KEY=... npm run eval   rules + Gemini
import { readFileSync, writeFileSync, existsSync } from "fs";
import type { Extracted, ExtractedEmail, FxInfo, RawEmail, Status } from "../lib/types";
import { extractAll, extractWithRules } from "../lib/extract";
import { vendorScore } from "../lib/fuzzy";
import { reconcile } from "../lib/reconcile";
import { demoStreams } from "../lib/demo-bank";
import { geminiModel } from "../lib/llm";
import { identifyWithRules, identifyVendors } from "../lib/vendors";

// load .env.local / .env if present (tsx does not do this)
for (const f of [".env.local", ".env"]) {
  if (!existsSync(f)) continue;
  for (const line of readFileSync(f, "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}

type Gold = Partial<Extracted> & { vendor_alts?: string[] };
type Case = { id: string; tag: string; email: RawEmail; expected: Gold };
const cases: Case[] = JSON.parse(readFileSync("data/eval/cases.json", "utf8"));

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

async function run(name: "rules" | "gemini") {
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
    process.stdout.write(Object.values(s).every(Boolean) ? "." : "x");
  }
  process.stdout.write("\n");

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
const dcases: DCase[] = JSON.parse(readFileSync("data/eval/descriptors.json", "utf8"));

async function runVendors(name: "rules" | "gemini") {
  const ids = name === "rules" ? new Map(dcases.map((c) => [c.descriptor, identifyWithRules(c.descriptor)])) : (await identifyVendors(dcases.map((c) => c.descriptor))).ids;
  const rows = dcases.map((c) => {
    const got = ids.get(c.descriptor)!;
    const vendorOk = c.vendor === null ? got.vendor === null : !!got.vendor && [c.vendor, ...c.vendor_alts].some((v) => vendorScore(v, got.vendor!) >= 85);
    const subOk = got.likelySubscription === c.subscription;
    return { descriptor: c.descriptor, expected: c.vendor, expectedSub: c.subscription, got: got.vendor, gotSub: got.likelySubscription, why: got.why, by: got.by, vendorOk, subOk };
  });
  process.stdout.write(rows.map((r) => (r.vendorOk ? "." : "x")).join("") + "\n");
  return { extractor: name, n: rows.length, vendorCorrect: rows.filter((r) => r.vendorOk).length, subCorrect: rows.filter((r) => r.subOk).length, rows };
}

(async () => {
  const prev = existsSync("data/eval/results.json") ? JSON.parse(readFileSync("data/eval/results.json", "utf8")) : {};
  const out: Record<string, unknown> = { ranAt: new Date().toISOString(), cases: cases.length };
  console.log("rules baseline");
  out.rules = await run("rules");
  if (process.env.GEMINI_API_KEY) {
    console.log("gemini", geminiModel());
    out.gemini = await run("gemini");
  } else if (prev.gemini) {
    out.gemini = prev.gemini; // keep the last model run
    console.log("no GEMINI_API_KEY, keeping previous Gemini results");
  } else {
    console.log("no GEMINI_API_KEY, skipping Gemini");
  }
  console.log("vendor identification, rules");
  const vend: Record<string, unknown> = { rules: await runVendors("rules") };
  if (process.env.GEMINI_API_KEY) {
    console.log("vendor identification, gemini");
    vend.gemini = await runVendors("gemini");
  } else if (prev.vendors?.gemini) vend.gemini = prev.vendors.gemini;
  out.vendors = vend;
  writeFileSync("data/eval/results.json", JSON.stringify(out, null, 2));
  for (const k of ["rules", "gemini"] as const) {
    const r = out[k] as Awaited<ReturnType<typeof run>> | undefined;
    if (!r) continue;
    void 0;
    console.log(`${k.padEnd(7)} fully correct ${r.fullyCorrect}/${r.n}  ` + FIELDS.map((f) => `${f} ${(r.field[f] * 100).toFixed(0)}%`).join("  ") + `  engine ${r.endToEnd.correct}/${r.endToEnd.total}`);
  }
  for (const k of ["rules", "gemini"]) {
    const v = vend[k] as { vendorCorrect: number; subCorrect: number; n: number } | undefined;
    if (v) console.log(`vendors ${k.padEnd(7)} right vendor ${v.vendorCorrect}/${v.n}  right subscription call ${v.subCorrect}/${v.n}`);
  }
})();
