// Parses a bank statement export (CSV) and finds the recurring charges.
// Handles the common Nigerian bank layouts: Date / Narration / Debit / Credit,
// or Date / Description / Amount with negatives for money out.
import type { BankStream, Cycle } from "./types";
import { identifyVendors, identifyWithRules } from "./vendors";

export type Row = { date: string; description: string; amount: number }; // amount > 0 means money out

function splitCsv(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') {
      if (q && line[i + 1] === '"') { cur += '"'; i++; } else q = !q;
    } else if ((c === "," || c === ";" || c === "\t") && !q) { out.push(cur.trim()); cur = ""; }
    else cur += c;
  }
  out.push(cur.trim());
  return out;
}

const MON: Record<string, string> = { jan: "01", feb: "02", mar: "03", apr: "04", may: "05", jun: "06", jul: "07", aug: "08", sep: "09", oct: "10", nov: "11", dec: "12" };

export function toIso(s: string): string | null {
  s = s.trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
  m = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})/); // Nigerian banks use day first
  if (m) return `${m[3].length === 2 ? "20" + m[3] : m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  m = s.match(/^(\d{1,2})[\s\-]([A-Za-z]{3})[a-z]*[\s\-,]+(\d{2,4})/);
  if (m && MON[m[2].toLowerCase()]) return `${m[3].length === 2 ? "20" + m[3] : m[3]}-${MON[m[2].toLowerCase()]}-${m[1].padStart(2, "0")}`;
  return null;
}

const gapDays = (a: string, b: string) => (new Date(b).getTime() - new Date(a).getTime()) / 86400000;

const num = (s: string) => {
  const n = Number((s || "").replace(/[₦,\sNGN]/gi, "").replace(/^\((.*)\)$/, "-$1"));
  return isFinite(n) ? n : 0;
};

export function parseStatement(csv: string): { rows: Row[]; skipped: number; refunds: Row[] } {
  if (/^%PDF/.test(csv)) throw new Error("That statement was saved before PDF support. Tap Replace and pick the PDF again.");
  const lines = csv.split(/\r?\n/).filter((l) => l.trim());
  // header = first line that names a date and a description-ish column
  const hIdx = lines.findIndex((l) => /date/i.test(l) && /(narration|description|details|remarks|particulars)/i.test(l));
  if (hIdx < 0) throw new Error("Could not find the header row. Expected columns like Date, Narration/Description, Debit/Credit or Amount.");
  const head = splitCsv(lines[hIdx]).map((h) => h.toLowerCase());
  const col = (re: RegExp) => head.findIndex((h) => re.test(h));
  const cDate = col(/trans(action)?\s*date|^date|posted/);
  const cDesc = col(/narration|description|details|remarks|particulars/);
  const cDebit = col(/debit|withdrawal|money out|dr\b/);
  const cCredit = col(/credit|deposit|money in|cr\b/);
  const cAmt = col(/^amount|amount\s*\(/);
  const rows: Row[] = [];
  const refunds: Row[] = [];
  let skipped = 0;
  for (const l of lines.slice(hIdx + 1)) {
    const c = splitCsv(l);
    const date = toIso(c[cDate >= 0 ? cDate : 0] || "");
    const description = (c[cDesc] || "").replace(/\s+/g, " ").trim();
    let amount = 0;
    if (cDebit >= 0) amount = num(c[cDebit]) || -num(c[cCredit]);
    else if (cAmt >= 0) amount = -num(c[cAmt]);
    if (date && amount < 0 && /refund|reversal|reversed/i.test(description)) refunds.push({ date, description, amount: -amount });
    // under ₦100 is card verification or FX dust, never a plan
    if (!date || !description || amount < 100) { skipped++; continue; }
    rows.push({ date, description, amount });
  }
  if (!rows.length) throw new Error("No money-out rows found in that file.");
  // a charge refunded within 10 days for the same amount never happened.
  // Match each refund to the closest earlier charge that shares a word with it.
  const words = (d: string) => new Set(d.toLowerCase().split(/[^a-z]+/).filter((w) => w.length >= 4 && !/^(from|transfer|limited|payments?|refund(ed)?|reversal)$/.test(w)));
  const drop = new Set<number>();
  for (const f of refunds) {
    const fw = words(f.description);
    let best = -1;
    rows.forEach((r, i) => {
      if (drop.has(i) || Math.abs(r.amount - f.amount) > 0.01 || r.date > f.date || gapDays(r.date, f.date) > 10) return;
      if (![...words(r.description)].some((w) => fw.has(w))) return;
      if (best < 0 || r.date >= rows[best].date) best = i;
    });
    if (best >= 0) drop.add(best);
  }
  const kept = rows.filter((_, i) => !drop.has(i));
  return { rows: kept, skipped: skipped + rows.length - kept.length, refunds };
}

const STORES: [RegExp, string][] = [
  [/google\s*play|google \*|googleplay/i, "Google Play"],
  [/apple\.com\/bill|itunes|app\s*store|apple services/i, "Apple"],
];
export const storeOf = (d: string) => (/reversal|refund/i.test(d) ? null : STORES.find(([re]) => re.test(d))?.[1] ?? null);

// Groups charges whose amounts sit within 12% of each other (FX drift and
// small price moves stay together, different apps split apart).
export function clusterByAmount(rs: Row[]): Row[][] {
  const sorted = [...rs].sort((a, b) => a.amount - b.amount);
  const out: Row[][] = [];
  for (const r of sorted) {
    const c = out[out.length - 1];
    if (c && r.amount <= c[0].amount * 1.12) c.push(r);
    else out.push([r]);
  }
  return out.map((c) => c.sort((a, b) => a.date.localeCompare(b.date)));
}

const DAY = 86400000;

function cycleFrom(dates: string[]): Cycle {
  if (dates.length < 2) return "monthly";
  const gaps = dates.slice(1).map((d, i) => gapDays(dates[i], d));
  const avg = gaps.reduce((s, g) => s + g, 0) / gaps.length;
  if (avg >= 5 && avg <= 9) return "weekly";
  // app stores and wallet cards drift: retries, FX holds, skipped months
  if (avg >= 24 && avg <= 45) return "monthly";
  if (avg >= 340 && avg <= 390) return "yearly";
  return "unknown";
}

function addCycle(d: string, c: Cycle) {
  const dt = new Date(d + "T00:00:00Z");
  if (c === "weekly") dt.setUTCDate(dt.getUTCDate() + 7);
  else if (c === "yearly") dt.setUTCFullYear(dt.getUTCFullYear() + 1);
  else dt.setUTCMonth(dt.getUTCMonth() + 1);
  return dt.toISOString().slice(0, 10);
}

// Group by identified vendor; recurring = 2+ charges at a regular cycle, or
// one charge from a brand the AI says is subscription-billed.
export async function streamsFromStatement(csv: string): Promise<{ streams: BankStream[]; stopped: string[]; rows: number; skipped: number; vendorError?: string; extractor: "gemini" | "rules" | "mixed" }> {
  const { rows, skipped } = parseStatement(csv);
  const end = rows.reduce((m, r) => (r.date > m ? r.date : m), "");
  const stopped: string[] = [];
  // Only lines that could be recurring go to the AI: they repeat (ignoring
  // reference numbers), or look like an online merchant. One-off POS buys,
  // transfers and bank charges are left to the rules. Keeps a full year fast.
  const key = (d: string) => d.toLowerCase().replace(/[0-9#*\/.-]+/g, " ").replace(/\s+/g, " ").trim();
  const counts = new Map<string, number>();
  for (const r of rows) counts.set(key(r.description), (counts.get(key(r.description)) || 0) + 1);
  const worth = (d: string) =>
    !/(nip trf|trf to|trf frm|transfer|cash wdl|atm|stamp duty|vat on|sms alert|salary|reversal|airtime|vtu|mobile data|auto-?save|owealth|withdrawal|payout|ussd|refunded)/i.test(d) &&
    ((counts.get(key(d)) || 0) >= 2 || /(\*|\.com|\.io|subscr|premium|plus|\bpro\b|bill|membership|monthly)/i.test(d));
  // the rules already settle known brands, stores, transfers and POS: don't spend AI quota on them
  const settled = (d: string) => { if (storeOf(d)) return true; const v = identifyWithRules(d); return v.category === "transfer" || v.confidence >= 0.7; };
  const forAi = [...new Set(rows.map((r) => r.description).filter((d) => worth(d) && !settled(d)))].slice(0, 120);
  const { ids, error } = await identifyVendors(forAi);
  for (const r of rows) if (!ids.has(r.description)) ids.set(r.description, identifyWithRules(r.description));
  const groups = new Map<string, Row[]>();
  for (const r of rows) {
    const store = storeOf(r.description);
    if (store) {
      // one store line hides many apps: split by price, one stream per plan
      ids.set(r.description, { descriptor: r.description, vendor: store, category: "subscription", likelySubscription: true, why: `Billed through ${store}`, domain: null, confidence: 0.9, by: ids.get(r.description)?.by || "rules" });
      continue;
    }
    const id = ids.get(r.description)!;
    if (!id.vendor || id.category === "transfer") continue;
    const k = id.vendor.toLowerCase();
    groups.set(k, [...(groups.get(k) || []), r]);
  }
  const storeRows = new Map<string, Row[]>();
  for (const r of rows) {
    const st = storeOf(r.description);
    if (st) storeRows.set(st, [...(storeRows.get(st) || []), r]);
  }
  for (const [st, rs] of storeRows)
    clusterByAmount(rs).forEach((c) => {
      if (c.length >= 2) groups.set(`${st.toLowerCase()} ${Math.round(c[c.length - 1].amount)}`, c);
    });
  const streams: BankStream[] = [];
  for (const [, rs] of groups) {
    rs.sort((a, b) => a.date.localeCompare(b.date));
    const id = ids.get(rs[rs.length - 1].description)!;
    const store = storeOf(rs[0].description);
    const dates = rs.map((r) => r.date);
    const cycle = cycleFrom(dates);
    const regular = rs.length >= 2 && (cycle !== "unknown" || !!store);
    if (!regular && !(id.likelySubscription && rs.length >= 1)) continue;
    // the model knows a food delivery app ordered monthly is not a subscription
    if (id.by === "gemini" && !id.likelySubscription && ["food", "shopping", "transport"].includes(id.category)) continue;
    // amounts of a subscription stay within a band; skip shopping sprees at one store
    const amts = rs.map((r) => r.amount);
    if (!id.likelySubscription && Math.max(...amts) / Math.min(...amts) > 1.6) continue;
    const last = rs[rs.length - 1];
    const label0 = store ? `${store} · ₦${Math.round(last.amount).toLocaleString("en-US")}` : id.vendor!;
    // last charge is more than a cycle and three weeks before the statement ends: you already stopped it
    const c = cycle === "unknown" ? "monthly" : cycle;
    if (gapDays(addCycle(last.date, c), end) > 21) {
      stopped.push(label0);
      continue;
    }
    const label = store ? `${store} · ₦${Math.round(last.amount).toLocaleString("en-US")}` : id.vendor!;
    streams.push({
      id: "csv-" + label.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
      merchant: last.description,
      vendor: label,
      store: store || null,
      vendorBy: id.by,
      vendorWhy: store ? `${rs.length} charges near this price through ${store}, likely one app's plan` : id.why,
      domain: id.domain ?? null,
      currency: "NGN",
      cycle: cycle === "unknown" ? "monthly" : cycle,
      last_amount: last.amount,
      last_date: last.date,
      predicted_next: addCycle(last.date, cycle === "unknown" ? "monthly" : cycle),
      txns: rs.map((r) => ({ date: r.date, amount: r.amount })),
    });
  }
  const bys = new Set(streams.map((s) => s.vendorBy));
  return { streams, stopped, rows: rows.length, skipped, vendorError: error, extractor: bys.size > 1 ? "mixed" : bys.has("gemini") ? "gemini" : "rules" };
}
