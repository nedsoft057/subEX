import type { BankStream, FxInfo } from "./types";

// Synthetic Nigerian naira card statement. Dollar subscriptions are
// generated at TODAY's mid-market rate plus a card FX spread, the way a
// naira card actually bills them, so the demo stays correct as rates move.
// Each line is labelled with what it is meant to exercise.

type Line = { date: string; ngn?: number; usd?: number; spread?: number };
type Def = { id: string; merchant: string; note: string; lines: Line[] };

const SPREAD = 0.035; // typical naira card FX markup

const DEFS: Def[] = [
  {
    id: "b-netflix",
    merchant: "NETFLIX.COM",
    note: "naira billed, matches receipt",
    lines: [{ date: "2026-10-02", ngn: 7000 }, { date: "2026-11-02", ngn: 7000 }, { date: "2026-12-02", ngn: 7000 }],
  },
  {
    id: "b-spotify",
    merchant: "Spotify P2C8A1F",
    note: "announced price change, should stay healthy",
    lines: [{ date: "2026-10-05", ngn: 1600 }, { date: "2026-11-05", ngn: 1600 }, { date: "2026-12-05", ngn: 1900 }],
  },
  {
    id: "b-openai",
    merchant: "OPENAI *CHATGPT SUBSCR",
    note: "dollar billed incl. 7.5% VAT, within FX spread",
    lines: [
      { date: "2026-10-08", usd: 21.5 },
      { date: "2026-11-08", usd: 21.5 },
      { date: "2026-12-08", usd: 21.5 },
    ],
  },
  {
    id: "b-adobe",
    merchant: "ADOBE *PHOTOGPHY PLAN",
    note: "SEEDED: silent price hike from $9.99 to $12.49",
    lines: [
      { date: "2026-09-14", usd: 9.99 },
      { date: "2026-10-14", usd: 9.99 },
      { date: "2026-11-14", usd: 12.49 },
    ],
  },
  {
    id: "b-canva",
    merchant: "CANVA* 04588-21 PRO",
    note: "SEEDED: trial converted to paid",
    lines: [{ date: "2026-11-21", usd: 14.99 }],
  },
  {
    id: "b-notion",
    merchant: "NOTION LABS, INC.",
    note: "last payment declined (see inbox)",
    lines: [
      { date: "2026-09-03", usd: 10 },
      { date: "2026-10-03", usd: 10 },
      { date: "2026-11-03", usd: 10 },
    ],
  },
  {
    id: "b-apple",
    merchant: "APPLE.COM/BILL",
    note: "SEEDED: ghost charge, no receipt",
    lines: [{ date: "2026-09-17", ngn: 4900 }, { date: "2026-10-17", ngn: 4900 }, { date: "2026-11-17", ngn: 4900 }],
  },
  {
    id: "b-showmax",
    merchant: "SHOWMAX NG",
    note: "SEEDED: ghost charge, no receipt",
    lines: [{ date: "2026-10-25", ngn: 3200 }, { date: "2026-11-25", ngn: 3200 }],
  },
];

function addMonth(iso: string) {
  const dt = new Date(iso + "T00:00:00Z");
  dt.setUTCMonth(dt.getUTCMonth() + 1);
  return dt.toISOString().slice(0, 10);
}

export function demoStreams(fx: FxInfo): (BankStream & { note: string })[] {
  return DEFS.map((d) => {
    const txns = d.lines.map((l) => ({
      date: l.date,
      amount: l.ngn ?? Math.round((l.usd as number) * fx.ngnPerUsd * (1 + (l.spread ?? SPREAD))),
    }));
    const last = txns[txns.length - 1];
    return {
      id: d.id,
      merchant: d.merchant,
      note: d.note,
      currency: "NGN",
      cycle: "monthly" as const,
      last_amount: last.amount,
      last_date: last.date,
      predicted_next: addMonth(last.date),
      txns,
    };
  });
}
