// Turns cryptic bank statement descriptors into the real vendor.
// "PAYSTACK*MLTCH 0291" -> DStv (MultiChoice), "SQSP* INV2938" -> Squarespace.
import { gemini, geminiReady } from "./llm";
import { normalizeVendor } from "./fuzzy";

export type VendorId = {
  descriptor: string;
  vendor: string | null; // null when it is not a merchant (transfers, cash, airtime top-ups to self)
  category: "subscription" | "utility" | "shopping" | "transfer" | "food" | "transport" | "other";
  likelySubscription: boolean;
  why: string;
  domain?: string | null;
  confidence: number;
  by: "gemini" | "rules";
};

const SYSTEM = `You identify merchants from Nigerian and international bank statement descriptors.
For each descriptor return the real brand a consumer would recognise.
Know payment processor prefixes and strip them: PAYSTACK*, FLW* or FLUTTERWAVE*, PP*/PAYPAL *, SQ*, SP*, GOOGLE *, APPLE.COM/BILL (Apple services), AMZN, MSFT *, and Nigerian bank narrations like "POS PURCHASE", "WEB PURCHASE", "NIP TRF", "USSD", "MOB TRF".
Wallet apps: "OPay Card Payment | Canva" is a card payment to Canva. OPay and Moniepoint internal moves ("Auto-save to OWealth", "Withdrawal and Payment", "Payout Returned", "Outstanding USSD Charge", airtime and mobile data top-ups) have vendor null.
App stores: keep "Google Play" or "Apple" as the vendor; the app behind it is worked out later.
Abbreviations matter: MLTCH or MULTICHOICE is DStv/GOtv, SQSP is Squarespace, NFLX is Netflix, YTPREMIUM/YouTubePremium is YouTube Premium.
vendor is null for person-to-person transfers, cash withdrawals, bank charges, VAT/stamp duty lines and salary credits.
likelySubscription is true only if this brand is normally billed on a recurring plan.
why: under 14 words, what in the descriptor told you.\ndomain: the brand's main website domain (e.g. \"netflix.com\", \"dstv.com\") if you are confident, else null.
Never invent a brand you cannot justify from the text; use null and confidence under 0.4 instead.`;

const SCHEMA = {
  type: "ARRAY",
  items: {
    type: "OBJECT",
    properties: {
      descriptor: { type: "STRING" },
      vendor: { type: "STRING", nullable: true },
      category: { type: "STRING", enum: ["subscription", "utility", "shopping", "transfer", "food", "transport", "other"] },
      likelySubscription: { type: "BOOLEAN" },
      why: { type: "STRING" },
      domain: { type: "STRING", nullable: true },
      confidence: { type: "NUMBER" },
    },
    required: ["descriptor", "vendor", "category", "likelySubscription", "why", "confidence"],
  },
};

// Rules baseline: strip processor noise, map a handful of known aliases.
const KNOWN: [RegExp, string, boolean][] = [
  [/netflix|nflx/i, "Netflix", true],
  [/spotify/i, "Spotify", true],
  [/openai|chatgpt/i, "ChatGPT", true],
  [/google ?play/i, "Google Play", true],
  [/apple\.com|itunes|app ?store/i, "Apple", true],
  [/adobe/i, "Adobe", true],
  [/canva/i, "Canva", true],
  [/notion/i, "Notion", true],
  [/apple\.com\/bill|itunes/i, "Apple", true],
  [/youtube/i, "YouTube Premium", true],
  [/showmax/i, "Showmax", true],
  [/figma/i, "Figma", true],
  [/gotv/i, "GOtv", true],
  [/dstv|multichoice|mltch/i, "DStv", true],
  [/anthropic|claude\.ai/i, "Claude", true],
];
// prepaid meters and betting wallets repeat but are not plans you cancel
const NOT_MERCHANT = /(card payment \| (monie ?point|moniepoint|palmpay|pos)\b|\bpos (purchase|payment|trf)|third-party merchant order|sporty|electricity|prepaid|kwh|bet9ja|sportybet|1xbet|nip trf|transfer|trf to|trf frm|cash wdl|atm wd|stamp duty|vat on|sms alert|salary|reversal|charges?\b|airtime|mobile data|auto-?save|owealth|withdrawal|payout|ussd|refunded|cashback|interest earned|opay card payment \| opay \|)/i;

export function identifyWithRules(descriptor: string): VendorId {
  if (NOT_MERCHANT.test(descriptor)) return { descriptor, vendor: null, category: "transfer", likelySubscription: false, why: "Looks like a transfer or bank charge", confidence: 0.5, by: "rules" };
  for (const [re, v, sub] of KNOWN) if (re.test(descriptor)) return { descriptor, vendor: v, category: sub ? "subscription" : "other", likelySubscription: sub, why: `Matched "${descriptor.match(re)?.[0]}"`, confidence: 0.7, by: "rules" };
  const n = normalizeVendor(descriptor.replace(/opay card payment\s*\|?/gi, " ").replace(/\b(pos|web|purchase|payment|paystack|flw|flutterwave|ng|lagos|abuja)\b/gi, " "));
  const v = n ? n.replace(/\b\w/g, (c) => c.toUpperCase()) : null;
  return { descriptor, vendor: v, category: "other", likelySubscription: false, why: "Cleaned up the descriptor text", confidence: 0.3, by: "rules" };
}

const memo = new Map<string, VendorId>();

export async function identifyVendors(descriptors: string[]): Promise<{ ids: Map<string, VendorId>; error?: string }> {
  const uniq = [...new Set(descriptors)];
  const ids = new Map<string, VendorId>();
  const todo = uniq.filter((d) => {
    const m = memo.get(d);
    if (m) ids.set(d, m);
    return !m;
  });
  let error: string | undefined;
  if (geminiReady() && todo.length) {
    try {
      const started = Date.now();
      for (let i = 0; i < todo.length; i += 60) {
        if (Date.now() - started > 30000) break; // leave the rest to the rules, stay inside the time limit
        const chunk = todo.slice(i, i + 60);
        const text = await gemini(`Identify these ${chunk.length} descriptors. Return one object per descriptor, same order, descriptor copied exactly.\n\n${chunk.map((d, n) => `${n + 1}. ${d}`).join("\n")}`, {
          system: SYSTEM,
          json: true,
          schema: SCHEMA,
          timeoutMs: 30000,
        });
        const arr = JSON.parse(text) as Omit<VendorId, "by">[];
        chunk.forEach((d, n) => {
          const hit = arr.find((a) => a.descriptor === d) || arr[n];
          const v: VendorId = hit
            ? { descriptor: d, vendor: hit.vendor || null, category: hit.category, likelySubscription: !!hit.likelySubscription, why: (hit.why || "").slice(0, 120), domain: hit.domain || null, confidence: Math.max(0, Math.min(1, hit.confidence ?? 0.5)), by: "gemini" }
            : identifyWithRules(d);
          memo.set(d, v);
          ids.set(d, v);
        });
      }
    } catch (e) {
      error = String(e).slice(0, 160);
    }
  }
  for (const d of uniq) if (!ids.has(d)) ids.set(d, identifyWithRules(d));
  return { ids, error };
}
