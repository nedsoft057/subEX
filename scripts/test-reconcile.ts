// Runs the demo pipeline offline and asserts every seeded scenario lands in
// the right state. Run: npm test
import inbox from "../data/demo/inbox.json";
import type { ExtractedEmail, RawEmail, FxInfo, Status } from "../lib/types";
import { extractWithRules } from "../lib/extract";
import { reconcile } from "../lib/reconcile";
import { demoStreams } from "../lib/demo-bank";
import cases from "../data/eval/cases.json";

const fx: FxInfo = { ngnPerUsd: 1500, rates: { USD: 1, NGN: 1500, GBP: 0.79, EUR: 0.92 }, source: "test", asOf: "test" };

// Use the expected (gold) extraction so this tests the engine, not the extractor.
const gold = new Map((cases as { id: string; expected: ExtractedEmail["data"] }[]).map((c) => [c.id, c.expected]));
const emails: ExtractedEmail[] = (inbox as RawEmail[]).map((email) => ({
  email,
  data: { ...extractWithRules(email), ...(gold.get(email.id) || {}) },
  extractor: "rules",
}));

const want: Record<string, Status> = {
  netflix: "matched", spotify: "matched", chatgpt: "matched", adobe: "price_hike", canva: "trial_converted",
  notion: "missed_payment", medium: "receipt_only", "apple.com": "ghost_charge", showmax: "ghost_charge",
};

let fail = 0;
for (const rate of [1300, 1500, 1800]) {
  const f = { ...fx, ngnPerUsd: rate, rates: { ...fx.rates, NGN: rate } };
  const items = reconcile(emails, demoStreams(f), f, 0.06, "2026-12-09");
  for (const [k, s] of Object.entries(want)) {
    const it = items.find((i) => i.name.toLowerCase().includes(k));
    const ok = it?.status === s;
    if (!ok) fail++;
    if (!ok || rate === 1500) console.log(`${ok ? "PASS" : "FAIL"} @${rate} ${k.padEnd(10)} ${it?.status ?? "missing"}${ok ? "" : " (want " + s + ")"}`);
  }
  const extra = items.filter((i) => !Object.keys(want).some((k) => i.name.toLowerCase().includes(k)));
  if (extra.length) { fail++; console.log("FAIL unexpected items", extra.map((e) => e.name + ":" + e.status)); }
}
console.log(fail ? `\n${fail} failure(s)` : "\nAll scenarios pass at 1300, 1500 and 1800 NGN/USD");
process.exit(fail ? 1 : 0);
