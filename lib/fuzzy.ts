// Deterministic vendor matching. No LLM here on purpose: matching must be
// repeatable and explainable, so every score can be shown to the user.

const PREFIXES = [/^paypal\s*\*\s*/, /^pp\s*\*\s*/, /^sq\s*\*\s*/, /^sp\s*\*?\s*/, /^pos\s+/, /^web\s+/];

const STOP = new Set([
  "inc", "llc", "ltd", "limited", "plc", "com", "www", "net", "io", "co", "ng", "bill", "billing",
  "subscr", "subscription", "subscriptions", "payment", "pmt", "purchase", "online", "help", "the",
  "lagos", "ie", "us", "gb", "dublin", "san", "francisco", "ca", "ref", "debit", "card", "pos", "web",
  "team", "receipt", "noreply", "no", "reply", "mail", "email", "hello", "support", "billing",
]);

// Statement descriptors that never look like the brand name.
const ALIASES: Record<string, string> = {
  "apple com bill": "apple",
  itunes: "apple",
  nflx: "netflix",
  sqsp: "squarespace",
  openai: "chatgpt openai",
  chatgpt: "chatgpt openai",
  "google youtube": "youtube",
  ytpremium: "youtube",
  amzn: "amazon",
  "amazon prime": "amazon prime",
  msft: "microsoft",
  dstv: "dstv multichoice",
  multichoice: "dstv multichoice",
  adobe: "adobe",
};

export function normalizeVendor(s: string): string {
  let x = s.toLowerCase().trim();
  // drop email address noise: "Netflix <info@account.netflix.com>"
  x = x.replace(/<[^>]*>/g, " ");
  for (const p of PREFIXES) x = x.replace(p, "");
  x = x.replace(/\.com\b/g, " com ").replace(/[^a-z0-9]+/g, " ");
  x = x.replace(/\b\d{3,}\b/g, " "); // store numbers, phone numbers
  let tokens = x.split(/\s+/).filter((t) => t && !STOP.has(t));
  let joined = tokens.join(" ");
  for (const [k, v] of Object.entries(ALIASES)) {
    if ((" " + joined + " ").includes(" " + k + " ") || joined === k) {
      joined = v;
      break;
    }
  }
  tokens = joined.split(" ").filter(Boolean);
  return tokens.join(" ");
}

function lev(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}

function ratio(a: string, b: string): number {
  if (!a.length && !b.length) return 100;
  return Math.round(100 * (1 - lev(a, b) / Math.max(a.length, b.length)));
}

// Same idea as RapidFuzz token_set_ratio.
export function tokenSetRatio(a: string, b: string): number {
  const A = new Set(a.split(" ").filter(Boolean));
  const B = new Set(b.split(" ").filter(Boolean));
  const inter = [...A].filter((t) => B.has(t)).sort();
  const dA = [...A].filter((t) => !B.has(t)).sort();
  const dB = [...B].filter((t) => !A.has(t)).sort();
  const t0 = inter.join(" ");
  const t1 = [t0, ...dA].filter(Boolean).join(" ");
  const t2 = [t0, ...dB].filter(Boolean).join(" ");
  const scores = [ratio(t1, t2)];
  if (t0) scores.push(ratio(t0, t1), ratio(t0, t2));
  return Math.max(...scores);
}

export function vendorScore(a: string, b: string): number {
  const na = normalizeVendor(a);
  const nb = normalizeVendor(b);
  if (!na || !nb) return 0;
  if (na === nb) return 100;
  const first = (s: string) => s.split(" ")[0];
  // "canva" vs "canva pro": brand token is a full match
  if (first(na).length >= 4 && first(na) === first(nb)) return 95;
  return tokenSetRatio(na, nb);
}

export const MATCH_THRESHOLD = 85;
