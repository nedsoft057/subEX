// The agent's case file: shared by the dashboard (client) and the API (server).
// Everything here is pure so it can run in either place.
import type { BankStream, ExtractedEmail, Reconciled } from "./types";

export type CaseKind = "negotiate" | "cancel";
export type ReadKind = "offer" | "refusal" | "stall" | "resolved" | "needs_info" | "other";
export type Recommend = "accept" | "counter" | "escalate" | "cancel" | "close" | "reply" | "wait";

export type Read = { kind: ReadKind; summary: string; offer?: string | null; recommend: Recommend; why: string; by: "gemini" | "rules" };

export type Msg = {
  id: string;
  role: "agent" | "support";
  subject?: string;
  body: string;
  at: string; // ISO time
  status?: "draft" | "sent";
  via?: "gmail" | "manual" | "demo";
  read?: Read; // the agent's reading of a support message
  by?: "gemini" | "rules";
};

export type Facts = {
  vendor: string;
  status: Reconciled["status"];
  oldPrice: string | null;
  newPrice: string | null;
  increasePct: number | null;
  customerSince: string | null; // e.g. "September 2026"
  payments: number;
  lastCharge: string | null; // "₦17,636 on 14 Nov"
  descriptor: string | null;
  trialEnd: string | null;
};

export type Case = {
  id: string;
  itemId: string;
  vendor: string;
  kind: CaseKind;
  facts: Facts;
  to: string;
  threadId?: string;
  messages: Msg[];
  state: "drafting" | "waiting" | "resolved" | "closed";
  createdAt: string;
};

const sym = (c: string) => (c === "NGN" ? "₦" : c === "USD" ? "$" : c === "GBP" ? "£" : c === "EUR" ? "€" : c + " ");
export const fmtMoney = (n: number, c: string) => sym(c) + n.toLocaleString("en-US", { minimumFractionDigits: c === "NGN" ? 0 : 2, maximumFractionDigits: c === "NGN" ? 0 : 2 });
const monthYear = (d: string) => new Date(d + "T00:00:00Z").toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
const dayMon = (d: string) => new Date(d + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

export function factsFrom(it: Reconciled, stream?: BankStream, emails: ExtractedEmail[] = []): Facts {
  const firstCharge = stream?.txns.length ? [...stream.txns].sort((a, b) => a.date.localeCompare(b.date))[0].date : null;
  const firstEmail = emails.length ? [...emails].map((e) => e.email.date).sort()[0] : null;
  const since = [firstCharge, firstEmail].filter(Boolean).sort()[0] as string | undefined;
  const trial = emails.find((e) => e.data.kind === "trial_started");
  const cross = it.expected && it.charged && it.expected.currency !== it.charged.currency && it.chargedInExpectedCcy != null;
  return {
    vendor: it.name,
    status: it.status,
    oldPrice: it.expected ? fmtMoney(it.expected.amount, it.expected.currency) : null,
    newPrice: it.charged ? (cross ? `${fmtMoney(it.charged.amount, it.charged.currency)} (about ${fmtMoney(it.chargedInExpectedCcy!, it.expected!.currency)})` : fmtMoney(it.charged.amount, it.charged.currency)) : null,
    increasePct: it.gapPct != null ? Math.round(it.gapPct * 1000) / 10 : null,
    customerSince: since ? monthYear(since) : null,
    payments: stream?.txns.length || 0,
    lastCharge: it.charged ? `${fmtMoney(it.charged.amount, it.charged.currency)} on ${dayMon(it.charged.date)}` : null,
    descriptor: stream?.merchant || null,
    trialEnd: trial?.data.next_date ? dayMon(trial.data.next_date) : null,
  };
}

export function defaultKind(status: Reconciled["status"], stillUsing: boolean | undefined): CaseKind {
  if (status === "price_hike") return stillUsing === false ? "cancel" : "negotiate";
  return "cancel";
}

// ---------- rules-based agent (used when no AI key, and as a safety net) ----------

export function openingRules(f: Facts, kind: CaseKind): { subject: string; body: string } {
  if (kind === "negotiate") {
    return {
      subject: `Price increase on my ${f.vendor} subscription`,
      body: [
        `Hello ${f.vendor} team,`,
        ``,
        `I have been with ${f.vendor}${f.customerSince ? ` since ${f.customerSince}` : ""}${f.payments ? ` (${f.payments} payments)` : ""}. My plan was ${f.oldPrice ?? "my previous price"}, but my latest charge was ${f.newPrice ?? "higher"}${f.increasePct != null ? `, an increase of about ${f.increasePct}%` : ""}, and I cannot find any notice of a price change.`,
        ``,
        `I would like to keep my subscription. Could you restore my previous price, or tell me what loyalty or retention offers are available on my account? If neither is possible, please confirm how to cancel at the end of this billing period.`,
        ``,
        `Thank you.`,
      ].join("\n"),
    };
  }
  if (f.status === "trial_converted") {
    return {
      subject: `Cancel and refund: ${f.vendor} trial converted to paid`,
      body: `Hello,\n\nMy ${f.vendor} free trial ended${f.trialEnd ? ` on ${f.trialEnd}` : ""} and my card was charged ${f.lastCharge ?? "for the paid plan"}. I have not used the paid plan.\n\nPlease cancel my subscription now and refund that charge. Kindly confirm both by email.\n\nThank you.`,
    };
  }
  if (f.status === "ghost_charge") {
    return {
      subject: `Unrecognised recurring charge${f.descriptor ? `: ${f.descriptor}` : ""}`,
      body: `Hello,\n\nMy card shows a recurring charge${f.descriptor ? ` described as "${f.descriptor}"` : ""}${f.payments ? `, ${f.payments} payments so far` : ""}, most recently ${f.lastCharge ?? "this month"}. I cannot find an account or receipt for it.\n\nPlease tell me which account this is linked to. If it is a subscription I did not authorise, please cancel it, stop future charges and refund the payments.\n\nThank you.`,
    };
  }
  return {
    subject: `Cancel my ${f.vendor} subscription`,
    body: `Hello,\n\nPlease cancel my ${f.vendor} subscription at the end of the current billing period and confirm by email. My last charge was ${f.lastCharge ?? "recent"}.\n\nThank you.`,
  };
}

const PRICE = /(\$|₦|£|€|USD|NGN)\s?[\d,]+(\.\d{1,2})?/;

export function readRules(reply: string): Read {
  const t = reply.toLowerCase();
  const offer = (reply.match(/\d{1,2}\s?% off(?:[^.]|\.\d)*|\d{1,2}\s?percent(?:[^.]|\.\d)*/i)?.[0] || reply.match(PRICE)?.[0]) ?? null;
  if (/(has been cancel|have cancel|been refunded|refund (of|has)|applied|is now active|all set|done!|processed)/.test(t))
    return { kind: "resolved", summary: "Support says it is done.", offer, recommend: "close", why: "The reply confirms the change.", by: "rules" };
  if (/(confirm the email|account email|which email|verify|more information|last four)/.test(t))
    return { kind: "needs_info", summary: "Support needs a detail to find the account.", offer: null, recommend: "reply", why: "They asked a question before they can act.", by: "rules" };
  if (/(offer|discount|% off|percent off|credit|we can give|we can provide)/.test(t))
    return { kind: "offer", summary: `Support made an offer${offer ? `: ${offer}` : ""}.`, offer, recommend: "accept", why: "An offer on the table beats starting over; accept and ask for written confirmation.", by: "rules" };
  if (/(unable|can't|cannot|not able|no longer available|unfortunately)/.test(t))
    return { kind: "refusal", summary: "Support declined the request.", offer: null, recommend: "escalate", why: "Ask once for the retention team before cancelling.", by: "rules" };
  if (/(within \d+|passed (this|it) to|escalat|look into|get back|ticket|24|48)/.test(t))
    return /ticket|within \d+|24|48/.test(t)
      ? { kind: "stall", summary: "Support passed it on and promised an answer.", offer: null, recommend: "wait", why: "They gave a timeline, so no reply is needed yet. subEX keeps watching the thread.", by: "rules" }
      : { kind: "stall", summary: "Support is holding the request.", offer: null, recommend: "reply", why: "A short follow-up keeps the ticket moving.", by: "rules" };
  return { kind: "other", summary: "Reply did not say yes or no.", offer, recommend: "reply", why: "Restate the request clearly.", by: "rules" };
}

export function nextRules(c: Case, read: Read): { subject: string; body: string } | null {
  const f = c.facts;
  const subj = `Re: ${c.messages.find((m) => m.role === "agent")?.subject ?? c.vendor}`;
  switch (read.recommend) {
    case "wait":
      return null;
    case "close":
      return { subject: subj, body: `Thank you for sorting this out. Please send a written confirmation to this email for my records.\n\nThank you.` };
    case "accept":
      return { subject: subj, body: `Thank you, I would like to accept ${read.offer ?? "that offer"}. Please confirm by email that it has been applied to my account and when it takes effect.\n\nThank you.` };
    case "counter":
      return { subject: subj, body: `Thank you for the offer. As a customer${f.customerSince ? ` since ${f.customerSince}` : ""}, could you match my previous price of ${f.oldPrice ?? "my old plan"}? If not, I will accept ${read.offer ?? "your offer"}.\n\nThank you.` };
    case "escalate":
      return c.kind === "negotiate"
        ? { subject: subj, body: `I understand. Before I decide, could you pass this to your retention or billing team to check for any offer on my account? If nothing is available, please cancel my subscription at the end of this billing period and confirm by email.\n\nThank you.` }
        : { subject: subj, body: `I understand. Please escalate this to a supervisor. I did not authorise this charge and would like it cancelled and refunded.\n\nThank you.` };
    case "cancel":
      return { subject: subj, body: `Thank you. In that case please cancel my subscription at the end of this billing period and confirm by email.\n\nThank you.` };
    default:
      return read.kind === "needs_info"
        ? { subject: subj, body: `The account uses the email address I am writing from. Please let me know if you need anything else to proceed.\n\nThank you.` }
        : { subject: subj, body: `Thank you for the update. Could you share a ticket number and an expected date for a resolution?\n\nThank you.` };
  }
}

// Canned support replies so the flow can be demonstrated end to end without a real vendor.
export const DEMO_REPLIES: Record<CaseKind, string[]> = {
  negotiate: [
    "Hi there, thanks for reaching out! I've passed your request to our billing team and you should hear back within 48 hours. Your ticket number is #48213.",
    "Thanks for your patience. We aren't able to roll back the new price, but as a valued member we can offer you 20% off for the next 6 months, which brings it to $9.99 per month. Would you like me to apply that?",
    "Done! The 20% discount has been applied and will show on your next invoice. Thanks for staying with us.",
  ],
  cancel: [
    "Hello, happy to help. Could you confirm the email address on the account so I can locate the subscription?",
    "Thanks. Your subscription has been cancelled and a refund for the last charge has been issued. Please allow 5 to 10 business days for it to appear.",
  ],
};
