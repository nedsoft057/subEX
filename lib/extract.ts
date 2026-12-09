import type { Cycle, EmailKind, Extracted, ExtractedEmail, RawEmail } from "./types";
import { gemini, geminiReady, pool } from "./llm";

const SYSTEM = `You read one email and decide what it says about a recurring subscription.
Classify it as exactly one kind:
- receipt: confirms a subscription payment was taken (or an invoice that was paid)
- price_change: announces the subscription price is changing
- payment_failed: a subscription payment was declined, failed, or is overdue
- trial_started: a free trial began and will convert to paid
- not_subscription: anything else (one-off orders, refunds, marketing, newsletters, shipping)

Rules:
- vendor: the brand the user pays (e.g. "Netflix", "Adobe", "ChatGPT"), not the payment processor (Paystack, Stripe, PayPal, Flutterwave). For Google Play or Apple App Store receipts, the vendor is the app or service being paid for (e.g. a Google Play receipt for "ChatGPT Plus" is vendor "ChatGPT"); use "Google Play" or "Apple" only for the store's own products (Google One, YouTube Premium, iCloud+, Apple Music).
- amount: the TOTAL the user pays per cycle, including VAT/tax. For price_change use the NEW price. For trial_started use the price after the trial. Ignore subtotals, discounts, and old prices.
- currency: ISO 4217 code. "₦" or "N" before digits is NGN. "$" with no other hint is USD. "£" GBP, "€" EUR.
- cycle: weekly, monthly, yearly, or unknown.
- charge_date: date the payment was taken or attempted (YYYY-MM-DD), else null.
- next_date: next billing date, trial end date, or the date a new price takes effect (YYYY-MM-DD), else null.
- evidence: copy the shortest exact phrase from the email that shows the amount (under 12 words).
- confidence: 0 to 1, how sure you are of vendor + amount.
- For not_subscription, still fill vendor if obvious and set amount null.
Never invent values. Use null when the email does not say.`;

const SCHEMA = {
  type: "OBJECT",
  properties: {
    kind: { type: "STRING", enum: ["receipt", "price_change", "payment_failed", "trial_started", "not_subscription"] },
    vendor: { type: "STRING", nullable: true },
    plan: { type: "STRING", nullable: true },
    amount: { type: "NUMBER", nullable: true },
    currency: { type: "STRING", nullable: true },
    cycle: { type: "STRING", enum: ["weekly", "monthly", "yearly", "unknown"] },
    charge_date: { type: "STRING", nullable: true },
    next_date: { type: "STRING", nullable: true },
    evidence: { type: "STRING", nullable: true },
    confidence: { type: "NUMBER" },
  },
  required: ["kind", "vendor", "amount", "currency", "cycle", "charge_date", "next_date", "evidence", "confidence"],
};

function emailToText(e: RawEmail) {
  const body = e.body.length > 6000 ? e.body.slice(0, 6000) + "\n[truncated]" : e.body;
  return `From: ${e.from}\nSubject: ${e.subject}\nSent: ${e.date}\n\n${body}`;
}

function clean(d: Partial<Extracted>): Extracted {
  const iso = (s: unknown) => (typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null);
  const kinds: EmailKind[] = ["receipt", "price_change", "payment_failed", "trial_started", "not_subscription"];
  const cycles: Cycle[] = ["weekly", "monthly", "yearly", "unknown"];
  return {
    kind: kinds.includes(d.kind as EmailKind) ? (d.kind as EmailKind) : "not_subscription",
    vendor: typeof d.vendor === "string" && d.vendor.trim() ? d.vendor.trim() : null,
    plan: typeof d.plan === "string" && d.plan.trim() ? d.plan.trim() : null,
    amount: typeof d.amount === "number" && isFinite(d.amount) ? Math.round(d.amount * 100) / 100 : null,
    currency: typeof d.currency === "string" ? d.currency.toUpperCase().slice(0, 3) : null,
    cycle: cycles.includes(d.cycle as Cycle) ? (d.cycle as Cycle) : "unknown",
    charge_date: iso(d.charge_date),
    next_date: iso(d.next_date),
    evidence: typeof d.evidence === "string" ? d.evidence.slice(0, 140) : null,
    confidence: typeof d.confidence === "number" ? Math.max(0, Math.min(1, d.confidence)) : 0.5,
  };
}

export async function extractWithGemini(e: RawEmail): Promise<Extracted> {
  const text = await gemini(emailToText(e), { system: SYSTEM, json: true, schema: SCHEMA });
  return clean(JSON.parse(text));
}

// ---------------------------------------------------------------------------
// Rule-based baseline. Used when no API key is set, and as the comparison
// point in the eval so we can show what the model adds.
// ---------------------------------------------------------------------------

const MONTHS: Record<string, string> = {
  jan: "01", feb: "02", mar: "03", apr: "04", may: "05", jun: "06",
  jul: "07", aug: "08", sep: "09", oct: "10", nov: "11", dec: "12",
};

function findDates(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/\b(\d{4})-(\d{2})-(\d{2})\b/g)) out.push(`${m[1]}-${m[2]}-${m[3]}`);
  for (const m of text.matchAll(/\b([A-Z][a-z]{2})[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})\b/g)) {
    const mo = MONTHS[m[1].toLowerCase()];
    if (mo) out.push(`${m[3]}-${mo}-${m[2].padStart(2, "0")}`);
  }
  for (const m of text.matchAll(/\b(\d{1,2})\s+([A-Z][a-z]{2})[a-z]*\.?,?\s+(\d{4})\b/g)) {
    const mo = MONTHS[m[2].toLowerCase()];
    if (mo) out.push(`${m[3]}-${mo}-${m[1].padStart(2, "0")}`);
  }
  return out;
}

export function extractWithRules(e: RawEmail): Extracted {
  const text = `${e.subject}\n${e.body}`;
  const low = text.toLowerCase();

  let kind: EmailKind = "not_subscription";
  const subj = e.subject.toLowerCase();
  const failedRe = /(payment (was |has been )?(declined|failed|unsuccessful)|couldn.t (process|charge|renew)|could not (process|charge|renew)|unable to (process|charge|renew)|subscription (is |has been )?(suspended|on hold|paused) due to payment|card (was )?declined)/;
  if (failedRe.test(subj) || (failedRe.test(low) && !/(receipt|invoice|thank you for your payment|payment received)/.test(subj))) kind = "payment_failed";
  else if (/(price (is )?(changing|increase|update)|new price|prices are going up)/.test(low)) kind = "price_change";
  else if (/(free trial|trial (has )?start|trial ends)/.test(low)) kind = "trial_started";
  else if (/(receipt|invoice|payment (received|confirmation|successful)|thanks for your payment|renewed|subscription)/.test(low)) kind = "receipt";
  if (/(refund|order shipped|has shipped|% off|sale ends|black friday)/.test(low) && kind === "receipt") kind = "not_subscription";

  // First money-looking thing wins. This is the known weakness: it grabs
  // subtotals and old prices.
  let amount: number | null = null;
  let currency: string | null = null;
  let evidence: string | null = null;
  const money = /(₦|NGN\s?|\$|USD\s?|£|GBP\s?|€|EUR\s?)\s?([\d,]+(?:\.\d{1,2})?)/;
  const m = text.match(money);
  if (m) {
    const sym = m[1].trim();
    currency = sym === "₦" || sym === "NGN" ? "NGN" : sym === "£" || sym === "GBP" ? "GBP" : sym === "€" || sym === "EUR" ? "EUR" : "USD";
    amount = Number(m[2].replace(/,/g, ""));
    evidence = m[0];
  }

  let cycle: Cycle = "unknown";
  if (/(per year|\/yr|\/year|annual|yearly)/.test(low)) cycle = "yearly";
  else if (/(per month|\/mo\b|\/month|monthly)/.test(low)) cycle = "monthly";
  else if (/(per week|\/wk|weekly)/.test(low)) cycle = "weekly";

  const fromName = e.from.replace(/<.*>/, "").replace(/["']/g, "").trim();
  const domain = (e.from.match(/@([a-z0-9.-]+)/i)?.[1] || "").split(".").slice(-2, -1)[0] || null;
  let vendor = fromName || domain;
  // a Google Play or Apple receipt is for the app inside it, not the store
  if (/google play|googleplay|apple|itunes/i.test(e.from)) {
    const app = text.match(/\b(ChatGPT|Claude|Spotify|YouTube Premium|YouTube|Netflix|Canva|Duolingo|Telegram Premium|Snapchat\+?|CapCut|Notion|Grok|Gemini|Perplexity|Tinder|Bumble|Audiomack|Boomplay|Showmax|Truecaller|X Premium)\b/i)?.[1];
    if (app) vendor = app.replace(/^youtube$/i, "YouTube Premium");
  }

  const dates = findDates(text);
  return {
    kind,
    vendor: kind === "not_subscription" && !vendor ? null : vendor,
    plan: null,
    amount: kind === "not_subscription" ? null : amount,
    currency: kind === "not_subscription" ? null : currency,
    cycle,
    charge_date: kind === "receipt" || kind === "payment_failed" ? dates[0] || e.date.slice(0, 10) : null,
    next_date: dates.length > 1 ? dates[1] : kind === "price_change" || kind === "trial_started" ? dates[0] || null : null,
    evidence,
    confidence: 0.4,
  };
}

// ---------------------------------------------------------------------------

const memo = new Map<string, Extracted>();

const BATCH_SCHEMA = { type: "ARRAY", items: { ...SCHEMA, properties: { id: { type: "STRING" }, ...SCHEMA.properties }, required: ["id", ...SCHEMA.required] } };

// Several emails per request: far fewer calls, which matters on the free tier.
async function extractBatch(emails: RawEmail[]): Promise<Map<string, Extracted>> {
  const text = emails
    .map((e) => {
      const body = e.body.length > 2500 ? e.body.slice(0, 2500) + " [truncated]" : e.body;
      return `=== EMAIL id=${e.id} ===\nFrom: ${e.from}\nSubject: ${e.subject}\nSent: ${e.date}\n\n${body}`;
    })
    .join("\n\n");
  const out = await gemini(`Read each email below separately and return one object per email, with "id" copied exactly.\n\n${text}`, {
    system: SYSTEM,
    json: true,
    schema: BATCH_SCHEMA,
    timeoutMs: 30000,
  });
  const arr = JSON.parse(out) as (Partial<Extracted> & { id: string })[];
  const map = new Map<string, Extracted>();
  for (const r of arr) if (r && r.id) map.set(r.id, clean(r));
  return map;
}

export async function extractAll(emails: RawEmail[]): Promise<ExtractedEmail[]> {
  const result = new Map<string, ExtractedEmail>();
  const todo: RawEmail[] = [];
  for (const email of emails) {
    const hit = memo.get(email.id + ":" + email.subject);
    if (hit) result.set(email.id, { email, data: hit, extractor: "gemini" });
    else todo.push(email);
  }
  let error: string | undefined;
  if (geminiReady() && todo.length) {
    const started = Date.now();
    const chunks: RawEmail[][] = [];
    for (let i = 0; i < todo.length; i += 8) chunks.push(todo.slice(i, i + 8));
    await pool(chunks, 2, async (chunk) => {
      if (error || Date.now() - started > 35000) return; // stay well inside the 60s function limit
      try {
        const got = await extractBatch(chunk);
        for (const email of chunk) {
          const d = got.get(email.id);
          if (!d) continue;
          memo.set(email.id + ":" + email.subject, d);
          result.set(email.id, { email, data: d, extractor: "gemini" });
        }
      } catch (e) {
        error = String((e as Error).message || e).slice(0, 160);
      }
    });
  }
  return emails.map((email) => result.get(email.id) ?? { email, data: extractWithRules(email), extractor: "rules" as const, ...(error && geminiReady() ? { error } : {}) });
}
