import type { Reconciled } from "./types";
import { gemini, geminiReady } from "./llm";

export type Draft = { to: string; subject: string; body: string; by: "gemini" | "template" };

function money(n: number | null | undefined, ccy?: string) {
  if (n == null) return "an unknown amount";
  const sym = ccy === "NGN" ? "₦" : ccy === "USD" ? "$" : ccy === "GBP" ? "£" : ccy === "EUR" ? "€" : (ccy || "") + " ";
  return sym + n.toLocaleString("en-US", { maximumFractionDigits: ccy === "NGN" ? 0 : 2, minimumFractionDigits: ccy === "NGN" ? 0 : 2 });
}

function brief(it: Reconciled) {
  return [
    `Vendor: ${it.name}`,
    `Status: ${it.status}`,
    it.expected ? `Price on my receipts: ${money(it.expected.amount, it.expected.currency)} ${it.expected.cycle}` : "No receipt found in my inbox",
    it.charged ? `Last bank charge: ${money(it.charged.amount, it.charged.currency)} on ${it.charged.date}` : "No bank charge found",
    it.chargedInExpectedCcy != null && it.expected ? `That bank charge converts to ${money(it.chargedInExpectedCcy, it.expected.currency)}` : "",
    `Engine notes: ${it.reasons.join(" ")}`,
  ]
    .filter(Boolean)
    .join("\n");
}

const GOALS: Record<string, string> = {
  price_hike:
    "Write to the vendor's billing support. Point out I was charged more than my receipts show, give both numbers, ask them to explain the difference and refund it or restore my old price, otherwise cancel at the end of this period.",
  ghost_charge:
    "Write to the merchant. Say I see a recurring charge from them I do not recognise, ask what account or subscription it is for, and ask them to cancel it and stop future charges if I did not authorise it.",
  trial_converted:
    "Write to the vendor. My free trial converted to paid without me noticing. Ask them to cancel immediately and refund the charges since the trial ended, as I have not used the paid plan.",
  missed_payment:
    "Write a short note to myself (the user) explaining the payment failed, what will happen if not fixed, and the 2 steps to fix it (update card or switch to a dollar card). Address it to me, not the vendor.",
  receipt_only: "Write a short note to myself (the user) explaining this receipt has no matching card charge and where else it may be billed.",
  matched: "Write a short note to myself confirming this subscription is healthy and how much the card FX spread costs me.",
};

function template(it: Reconciled): Draft {
  const exp = it.expected ? money(it.expected.amount, it.expected.currency) : "";
  const got = it.charged ? money(it.charged.amount, it.charged.currency) : "";
  const conv = it.chargedInExpectedCcy != null && it.expected ? ` (about ${money(it.chargedInExpectedCcy, it.expected.currency)})` : "";
  const to = `${it.name} Billing Support`;
  switch (it.status) {
    case "price_hike":
      return {
        to,
        by: "template",
        subject: `Billing question: charged ${got} instead of ${exp}`,
        body: `Hello,\n\nMy receipts from you show ${exp} per ${it.expected?.cycle === "yearly" ? "year" : "month"}, but my card was charged ${got}${conv} on ${it.charged?.date}. I did not receive notice of a price change.\n\nPlease explain the difference and refund it, or restore my previous price. If that is not possible, please cancel my subscription at the end of the current period.\n\nThank you.`,
      };
    case "ghost_charge":
      return {
        to: `${it.name} Support`,
        by: "template",
        subject: `Unrecognised recurring charge of ${got}`,
        body: `Hello,\n\nI see a recurring charge of ${got} from "${it.name}" on my card, most recently on ${it.charged?.date}. I cannot find an account or receipt for it.\n\nPlease tell me what this charge is for. If it is a subscription I did not authorise, please cancel it and stop all future charges.\n\nThank you.`,
      };
    case "trial_converted":
      return {
        to,
        by: "template",
        subject: "Please cancel and refund: trial converted to paid",
        body: `Hello,\n\nMy free trial converted to a paid plan and my card has been charged ${got}${conv}. I have not used the paid plan.\n\nPlease cancel my subscription now and refund the charges made since the trial ended.\n\nThank you.`,
      };
    case "missed_payment":
      return {
        to: "You",
        by: "template",
        subject: `${it.name} payment failed`,
        body: `${it.name} could not charge your card${exp ? ` for ${exp}` : ""}. If it stays unpaid the plan will usually pause or downgrade.\n\nFix it: 1) update the card in your ${it.name} billing settings, 2) if your naira card blocks dollar payments, switch to a dollar or virtual card.`,
      };
    default:
      return { to: "You", by: "template", subject: it.name, body: it.reasons.join("\n") };
  }
}

export async function draftFor(it: Reconciled): Promise<Draft> {
  if (!geminiReady()) return template(it);
  try {
    const text = await gemini(
      `${GOALS[it.status] || GOALS.matched}\n\nFacts (use only these, never invent account numbers or dates):\n${brief(it)}\n\nReturn JSON {"to": string, "subject": string, "body": string}. Firm but polite, under 110 words, plain text, no em dashes, no placeholders like [Name], sign off with "Thank you." only.`,
      { json: true, temperature: 0.4, timeoutMs: 15000 },
    );
    const j = JSON.parse(text) as { to?: string; subject?: string; body?: string };
    if (!j.subject || !j.body) throw new Error("bad draft");
    return { to: j.to || template(it).to, subject: j.subject, body: j.body.replace(/—/g, ","), by: "gemini" };
  } catch {
    return template(it);
  }
}
