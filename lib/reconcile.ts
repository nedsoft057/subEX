import type { BankStream, ExtractedEmail, FxInfo, Reconciled, Status } from "./types";
import { MATCH_THRESHOLD, normalizeVendor, vendorScore } from "./fuzzy";
import { convert, toMonthly } from "./fx";
import { domainFromSender } from "./logos";

const DAY = 86400000;
const d = (s: string) => new Date(s + "T00:00:00Z").getTime();
const days = (a: string, b: string) => Math.round((d(a) - d(b)) / DAY);

type Group = {
  key: string;
  name: string;
  emails: ExtractedEmail[];
};

function emailDate(e: ExtractedEmail) {
  return e.data.charge_date || e.email.date.slice(0, 10);
}

function latest(list: ExtractedEmail[]) {
  return [...list].sort((a, b) => emailDate(b).localeCompare(emailDate(a)))[0];
}

function fmt(n: number, ccy: string) {
  const sym = ccy === "NGN" ? "₦" : ccy === "USD" ? "$" : ccy === "GBP" ? "£" : ccy === "EUR" ? "€" : ccy + " ";
  const dp = ccy === "NGN" ? 0 : 2;
  return sym + n.toLocaleString("en-US", { minimumFractionDigits: dp, maximumFractionDigits: dp });
}

export function groupEmails(emails: ExtractedEmail[]): Group[] {
  const groups: Group[] = [];
  for (const e of emails) {
    if (e.data.kind === "not_subscription" || !e.data.vendor) continue;
    const g = groups.find((g) => vendorScore(g.name, e.data.vendor!) >= MATCH_THRESHOLD);
    if (g) g.emails.push(e);
    else groups.push({ key: normalizeVendor(e.data.vendor), name: e.data.vendor, emails: [e] });
  }
  return groups;
}

export function reconcile(
  emails: ExtractedEmail[],
  streams: BankStream[],
  fx: FxInfo,
  tolerance: number,
  today = new Date().toISOString().slice(0, 10),
): Reconciled[] {
  const groups = groupEmails(emails);

  // Greedy best-first pairing of inbox vendors to bank streams.
  const pairs: { g: number; s: number; score: number }[] = [];
  groups.forEach((g, gi) =>
    streams.forEach((s, si) => {
      const names = [g.name, ...g.emails.map((e) => e.email.from)];
      const targets = [s.merchant, ...(s.vendor ? [s.vendor] : [])];
      // a store's name (or its receipt sender) says nothing about which app a store line is
      const score = s.store ? 0 : Math.max(...names.flatMap((n) => targets.map((t) => vendorScore(n, t))));
      if (score >= MATCH_THRESHOLD) pairs.push({ g: gi, s: si, score });
      else if (s.store) {
        // app store line: match the app by price, since the statement only says "Google Play"
        const priced = latest(g.emails.filter((e) => e.data.amount != null));
        const ngn = priced ? convert(priced.data.amount!, priced.data.currency || "USD", "NGN", fx) : null;
        if (ngn && s.txns.some((t) => Math.abs(t.amount - ngn) / ngn <= 0.06)) {
          const viaStore = g.emails.some((e) => new RegExp(s.store!.split(" ")[0], "i").test(e.email.from + " " + e.email.subject));
          pairs.push({ g: gi, s: si, score: viaStore ? 90 : 86 });
        }
      }
    }),
  );
  pairs.sort((a, b) => b.score - a.score);
  const gUsed = new Map<number, { s: number; score: number }>();
  const sUsed = new Set<number>();
  for (const p of pairs) {
    if (gUsed.has(p.g) || sUsed.has(p.s)) continue;
    gUsed.set(p.g, { s: p.s, score: p.score });
    sUsed.add(p.s);
  }

  const out: Reconciled[] = [];
  const toNgn = (amt: number, ccy: string) => convert(amt, ccy, "NGN", fx) ?? 0;

  groups.forEach((g, gi) => {
    const by = (k: string) => g.emails.filter((e) => e.data.kind === k);
    const receipt = latest(by("receipt"));
    const withAmount = (list: ExtractedEmail[]) => latest(list.filter((e) => e.data.amount != null));
    const change = latest(by("price_change"));
    const trial = latest(by("trial_started"));
    const failed = latest(by("payment_failed"));
    const reasons: string[] = [];

    // What should the bank be charging?
    // expected price: latest receipt that states an amount, else any email that does
    let exp = withAmount(by("receipt"))?.data;
    if (change?.data.amount != null) {
      const eff = change.data.next_date;
      if (!eff || eff <= today) {
        exp = change.data;
        reasons.push(`Price change email says ${fmt(change.data.amount, change.data.currency || "USD")} from ${eff || "now"}, so that is the expected price.`);
      }
    }
    if (!exp && trial?.data.amount != null) exp = trial.data;
    if (!exp) exp = withAmount(by("payment_failed"))?.data ?? withAmount(g.emails)?.data;
    const expected =
      exp && exp.amount != null
        ? { amount: exp.amount, currency: exp.currency || "USD", cycle: exp.cycle === "unknown" ? ("monthly" as const) : exp.cycle }
        : null;

    const m = gUsed.get(gi);
    const base = {
      id: "g-" + g.key.replace(/\s+/g, "-"),
      name: g.name,
      expected,
      emailIds: g.emails.map((e) => e.email.id),
      domain: g.emails.map((e) => domainFromSender(e.email.from)).find((d) => d && !/^(google|apple|paystack|flutterwave|stripe|paypal)\./.test(d)) ?? null,
    };

    if (!m) {
      let status: Status = "receipt_only";
      if (failed && (!receipt || emailDate(failed) >= emailDate(receipt))) {
        status = "missed_payment";
        reasons.push(`"${failed.email.subject}" on ${emailDate(failed)}${streams.length ? " and no matching charge on this card" : ""}.`);
      } else if (trial && !receipt) {
        reasons.push(`Free trial ends ${trial.data.next_date || "soon"} and has not charged this card yet. Cancel before then if you do not want it.`);
      } else {
        reasons.push(
          streams.length
            ? "Receipt found but no recurring charge on this card. It may be billed to another card, PayPal, or an app store."
            : "Found in your inbox. Add a bank statement so subEX can check what was actually charged.",
        );
      }
      out.push({
        ...base,
        status,
        reasons,
        matchScore: null,
        charged: null,
        chargedInExpectedCcy: null,
        gapPct: null,
        monthlyNgn: status === "receipt_only" && receipt && expected ? toMonthly(toNgn(expected.amount, expected.currency), expected.cycle) : 0,
        streamId: null,
        nextDate: trial?.data.next_date || receipt?.data.next_date || null,
      });
      return;
    }

    const s = streams[m.s];
    if (s.store && vendorScore(g.name, s.store) >= MATCH_THRESHOLD) {
      // the receipt only names the store too; keep the price label so rows stay distinct
      base.name = s.vendor || s.store;
      reasons.unshift(`A ${s.store} email has the same price as this ${s.store} charge. Open it to see which app it is.`);
    } else if (s.store) {
      base.name = `${g.name} via ${s.store}`;
      reasons.unshift(`The statement only says "${s.store}". The ${g.name} receipt price lines up with this ${s.store} charge, so this is ${g.name} billed through ${s.store}.`);
    } else reasons.unshift(`Inbox "${g.name}" matched bank line "${s.merchant}"${s.vendor ? ` (identified as ${s.vendor})` : ""}, vendor score ${m.score}/100.`);
    const charged = { amount: s.last_amount, currency: s.currency, date: s.last_date };
    const inExp = expected ? convert(s.last_amount, s.currency, expected.currency, fx) : null;
    const gap = expected && inExp != null ? (inExp - expected.amount) / expected.amount : null;

    if (expected && inExp != null && s.currency !== expected.currency) {
      reasons.push(
        `${fmt(s.last_amount, s.currency)} at ${fx.ngnPerUsd.toFixed(0)} NGN/USD mid-market is ${fmt(inExp, expected.currency)} vs ${fmt(expected.amount, expected.currency)} expected (${gap! >= 0 ? "+" : ""}${(gap! * 100).toFixed(1)}%).`,
      );
    }

    // Was the receipt's charge actually seen by the bank?
    if (receipt?.data.charge_date) {
      const near = s.txns.find((t) => Math.abs(days(t.date, receipt.data.charge_date!)) <= 3);
      reasons.push(
        near
          ? `Receipt dated ${receipt.data.charge_date} lines up with a bank charge on ${near.date}.`
          : `No bank charge within 3 days of the receipt dated ${receipt.data.charge_date}.`,
      );
    }

    let status: Status = "matched";
    if (failed && emailDate(failed) > s.last_date) {
      status = "missed_payment";
      reasons.push(`Payment failed on ${emailDate(failed)} and the last successful charge was ${s.last_date}.`);
    } else if (trial && !receipt && trial.data.next_date && s.txns.some((t) => t.date >= trial.data.next_date!)) {
      status = "trial_converted";
      const first = [...s.txns].sort((a, b) => a.date.localeCompare(b.date)).find((t) => t.date >= trial.data.next_date!)!;
      reasons.push(`Free trial ended ${trial.data.next_date}; the card has been charged since ${first.date} with no receipt in the inbox.`);
    } else if (gap != null && gap > tolerance) {
      status = "price_hike";
      reasons.push(
        s.currency !== expected!.currency
          ? `Gap is above the ${(tolerance * 100).toFixed(0)}% allowance for card FX spread, so this is more than exchange rate noise.`
          : `Charged more than the receipt price.`,
      );
    } else if (gap != null && s.currency !== expected!.currency && gap > 0) {
      reasons.push(`Within the ${(tolerance * 100).toFixed(0)}% FX spread allowance. Healthy, but the card's exchange rate costs you ${(gap * 100).toFixed(1)}%.`);
    }

    out.push({
      ...base,
      status,
      reasons,
      matchScore: m.score,
      charged,
      chargedInExpectedCcy: inExp,
      gapPct: gap,
      monthlyNgn: status === "missed_payment" ? 0 : toMonthly(toNgn(s.last_amount, s.currency), s.cycle),
      streamId: s.id,
      nextDate: s.predicted_next || null,
    });
  });

  const noInbox = emails.length === 0;
  streams.forEach((s, si) => {
    if (sUsed.has(si)) return;
    const sorted = [...s.txns].sort((a, b) => a.date.localeCompare(b.date));
    const first = sorted[0]?.date;
    const named = s.vendor && s.vendor !== s.merchant ? [`"${s.merchant}" identified as ${s.vendor}${s.vendorWhy ? `: ${s.vendorWhy}` : ""}.`] : [];
    const base = {
      id: "s-" + s.id,
      name: s.vendor || s.merchant,
      matchScore: null,
      charged: { amount: s.last_amount, currency: s.currency, date: s.last_date },
      chargedInExpectedCcy: null,
      monthlyNgn: toMonthly(toNgn(s.last_amount, s.currency), s.cycle),
      emailIds: [],
      streamId: s.id,
      nextDate: s.predicted_next || null,
      domain: s.domain ?? null,
    };
    // The statement alone can show a price increase: the latest charge jumped
    // well past the previous one (beyond what FX movement explains).
    const prev = sorted.length >= 2 ? sorted[sorted.length - 2] : null;
    const jump = prev ? (s.last_amount - prev.amount) / prev.amount : 0;
    if (prev && jump > tolerance + 0.02) {
      out.push({
        ...base,
        status: "price_hike",
        reasons: [
          ...named,
          `Charged ${fmt(s.last_amount, s.currency)} on ${s.last_date}, up from ${fmt(prev.amount, s.currency)} on ${prev.date} (+${(jump * 100).toFixed(1)}%).`,
          `That is more than the ${(tolerance * 100).toFixed(0)}% allowance for exchange-rate movement, so it looks like a real price increase.`,
        ],
        expected: { amount: prev.amount, currency: s.currency, cycle: s.cycle },
        chargedInExpectedCcy: s.last_amount,
        gapPct: jump,
      });
      return;
    }
    out.push({
      ...base,
      status: "ghost_charge",
      reasons: [
        ...named,
        `Recurring charge on the card (${s.txns.length} payment${s.txns.length > 1 ? "s" : ""} since ${first}).`,
        s.store
          ? `${s.store} bills many apps under one name. ${noInbox ? "Connect Gmail and subEX will match this price to the app's receipt." : "No receipt in the inbox at this price, so check your " + s.store + " subscriptions."}`
          : noInbox
          ? "No inbox connected, so subEX cannot check for a receipt. Connect Gmail to see whether you signed up for it."
          : "No receipt, trial, or price email for this merchant in the inbox. Could be a forgotten subscription or a bundled app store charge.",
      ],
      expected: null,
      gapPct: null,
    });
  });

  const order: Status[] = ["price_hike", "trial_converted", "ghost_charge", "missed_payment", "receipt_only", "matched"];
  return out.sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status) || b.monthlyNgn - a.monthlyNgn);
}

export function leakNgn(items: Reconciled[], fx: FxInfo, hasInbox = true): number {
  let leak = 0;
  for (const it of items) {
    if (it.status === "trial_converted" || (it.status === "ghost_charge" && hasInbox)) leak += it.monthlyNgn;
    if (it.status === "price_hike" && it.expected && it.chargedInExpectedCcy != null) {
      const over = it.chargedInExpectedCcy - it.expected.amount;
      leak += toMonthly(convert(over, it.expected.currency, "NGN", fx) ?? 0, it.expected.cycle);
    }
  }
  return leak;
}
