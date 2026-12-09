// Turns a bank statement PDF into CSV text, in the browser, so a 100+ page
// statement never has to be uploaded whole. Works from the table layout:
// finds the header row (Date / Description / Debit / Credit / Amount), uses
// its x positions as column guides, anchors each transaction on its date, and
// stitches multi-line descriptions (OPay wraps them above and below the date).

export type PdfItem = { str: string; x: number; y: number; w: number };
export type PdfRow = { date: string; description: string; debit: number; credit: number };

const DATE_RE = /^(\d{1,2}[ -](jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[ -,]+\d{2,4}|\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}|\d{4}-\d{2}-\d{2})/i;

type Col = "date" | "desc" | "debit" | "credit" | "amount" | "balance" | "other";

function classify(h: string): Col {
  const t = h.toLowerCase();
  if (/(trans(action)?\.?\s*(time|date)|^date|posted|txn date)/.test(t)) return "date";
  if (/(narration|description|details|remarks|particulars)/.test(t)) return "desc";
  if (/(debit|withdrawal|money out|^dr\b)/.test(t)) return "debit";
  if (/(credit|deposit|money in|^cr\b)/.test(t)) return "credit";
  if (/balance/.test(t)) return "balance";
  if (/^amount/.test(t)) return "amount";
  return "other";
}

function lines(items: PdfItem[]) {
  const sorted = items.filter((i) => i.str.trim()).sort((a, b) => b.y - a.y || a.x - b.x);
  const out: { y: number; items: PdfItem[] }[] = [];
  for (const it of sorted) {
    const l = out.find((l) => Math.abs(l.y - it.y) < 2.5);
    if (l) l.items.push(it);
    else out.push({ y: it.y, items: [it] });
  }
  out.forEach((l) => l.items.sort((a, b) => a.x - b.x));
  return out;
}

const num = (s: string) => {
  const t = s.replace(/[₦,\s]|NGN/gi, "");
  if (!t || /^-+$/.test(t)) return 0;
  const n = Number(t.replace(/^\((.*)\)$/, "-$1"));
  return isFinite(n) ? n : 0;
};

const MONEY_RE = /^\(?-?[₦$]?\s?\d{1,3}(,\d{3})*(\.\d{1,2})?\)?(\s?(CR|DR))?$|^--?$/i;
const isMoney = (s: string) => MONEY_RE.test(s.trim()) && /\d|--/.test(s);

// Column widths change page to page (the PDF sizes each table to its rows),
// so the header only tells us the ORDER of the money columns. Each row is then
// read left to right: date, description text, then money cells in that order.
export function rowsFromPages(pages: PdfItem[][]): PdfRow[] {
  let money: Col[] | null = null;
  const rows: PdfRow[] = [];

  for (const items of pages) {
    const ls = lines(items.filter((i) => i.str.trim()));
    const hIdx = ls.findIndex((l) => {
      const txt = l.items.map((i) => i.str).join(" ").toLowerCase();
      return /(narration|description|details|remarks|particulars)/.test(txt) && /(debit|credit|amount|withdrawal|deposit)/.test(txt);
    });
    let body = ls;
    if (hIdx >= 0) {
      money = ls[hIdx].items.map((i) => classify(i.str)).filter((c) => c === "debit" || c === "credit" || c === "amount" || c === "balance");
      body = ls.slice(hIdx + 1);
    }
    if (!money || !money.length) continue;
    const order = money;

    type Anchor = { y: number; date: string; desc: string[]; cells: Partial<Record<Col, number>>; above: string[]; below: string[] };
    const anchors: Anchor[] = [];
    const frags: { y: number; text: string }[] = [];
    // where money starts on this page, to tell wrapped description text from reference numbers
    const moneyX: number[] = [];
    const parsed = body.map((l) => {
      const its = l.items.map((i) => ({ ...i, str: i.str.trim() }));
      const first = its[0]?.str || "";
      const m = first.match(DATE_RE);
      const firstMoney = its.findIndex((i, k) => k > 0 && isMoney(i.str));
      if (m && firstMoney > 0) moneyX.push(its[firstMoney].x);
      return { l, its, m, firstMoney };
    });
    const mx = moneyX.length ? moneyX.sort((a, b) => a - b)[Math.floor(moneyX.length / 2)] : Infinity;

    for (const { l, its, m, firstMoney } of parsed) {
      if (m && firstMoney > 0) {
        const desc = its.slice(1, firstMoney).map((i) => i.str).filter((t) => !DATE_RE.test(t) || t.length > 20);
        const vals = its.slice(firstMoney).filter((i) => isMoney(i.str)).slice(0, order.length);
        const cells: Partial<Record<Col, number>> = {};
        vals.forEach((v, k) => {
          const n = num(v.str.replace(/\s?(CR|DR)$/i, ""));
          cells[order[k]] = /DR$/i.test(v.str) ? -Math.abs(n) : n;
        });
        anchors.push({ y: l.y, date: m[1], desc, cells, above: [], below: [] });
      } else {
        const text = its.filter((i) => i.x < mx - 2 && !isMoney(i.str)).map((i) => i.str).join(" ").trim();
        if (text) frags.push({ y: l.y, text });
      }
    }
    for (const f of frags) {
      let best: Anchor | null = null;
      for (const a of anchors) if (!best || Math.abs(a.y - f.y) < Math.abs(best.y - f.y)) best = a;
      if (best && Math.abs(best.y - f.y) < 30) (f.y > best.y ? best.above : best.below).push(f.text);
    }
    for (const a of anchors) {
      const description = [...a.above, ...a.desc, ...a.below].join(" ").replace(/\s+/g, " ").trim();
      let debit = Math.abs(a.cells.debit || 0);
      let credit = Math.abs(a.cells.credit || 0);
      const amt = a.cells.amount;
      if (amt != null && !debit && !credit) {
        if (amt < 0) debit = -amt;
        else credit = amt;
      }
      if (description) rows.push({ date: a.date, description, debit, credit });
    }
  }
  return rows;
}

const q = (s: string) => `"${s.replace(/"/g, '""')}"`;

export function rowsToCsv(rows: PdfRow[]): string {
  return ["Date,Description,Debit,Credit", ...rows.map((r) => [q(r.date), q(r.description), r.debit || "", r.credit || ""].join(","))].join("\n");
}

/** Browser only: read a PDF File and return CSV text of its transactions. */
export async function pdfFileToCsv(file: File, onProgress?: (done: number, total: number) => void): Promise<{ csv: string; rows: number }> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  const pages: PdfItem[][] = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const tc = await page.getTextContent();
    pages.push(
      tc.items
        .filter((i): i is typeof i & { str: string; transform: number[]; width: number } => "str" in i)
        .map((i) => ({ str: i.str, x: i.transform[4], y: i.transform[5], w: i.width })),
    );
    page.cleanup();
    onProgress?.(p, doc.numPages);
  }
  const all = rowsFromPages(pages);
  // only money out matters, plus refunds (to cancel out refunded charges); keeps the upload small
  const rows = all.filter((r) => r.debit > 0 || /refund|reversal|reversed/i.test(r.description));
  if (!all.length) throw new Error("Could not find a transaction table in that PDF. If it is a scanned image, export a CSV or a text PDF from your bank app instead.");
  const { slimCsv } = await import("./parse-statement");
  return { csv: slimCsv(rowsToCsv(rows)).csv, rows: all.length };
}
