// Statement parsing with no server dependencies, so the browser can run it too
// and send only what matters (money out and refunds) instead of the whole file.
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

export const gapDays = (a: string, b: string) => (new Date(b).getTime() - new Date(a).getTime()) / 86400000;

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


const q = (s: string) => `"${s.replace(/"/g, '""')}"`;

/** Browser side: shrink any CSV statement to Date,Description,Debit,Credit rows the server needs. */
export function slimCsv(csv: string): { csv: string; rows: number } {
  // refunds are already netted out here, so only the remaining money-out rows go up
  // and lines that are never subscriptions (transfers, cash, POS, top-ups, bank fees) stay on the device
  const { rows } = parseStatement(csv);
  const noise = /(nip trf|\btrf\b|transfer (to|from)|cash wdl|atm|stamp duty|vat on|sms alert|salary|airtime|mobile data|auto-?save|owealth|withdrawal|payout|ussd|card payment \| (monie ?point|palmpay|pos)\b|\bpos (purchase|payment)|electricity|kwh|bet9ja|sportybet)/i;
  // keep the statement's last line too, so the server knows where the statement ends
  const last = rows.reduce<Row | null>((m, r) => (!m || r.date > m.date ? r : m), null);
  const all = rows.filter((r) => r === last || !noise.test(r.description)).map((r) => [r.date, r.description.slice(0, 140), r.amount, ""] as const);
  return { csv: ["Date,Description,Debit,Credit", ...all.map(([d, t, de, cr]) => [q(d), q(t), de, cr].join(","))].join("\n"), rows: all.length };
}
