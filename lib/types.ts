export type RawEmail = {
  id: string;
  from: string;
  subject: string;
  date: string; // ISO date the email was sent
  body: string;
};

export type EmailKind =
  | "receipt"
  | "price_change"
  | "payment_failed"
  | "trial_started"
  | "not_subscription";

export type Cycle = "weekly" | "monthly" | "yearly" | "unknown";

export type Extracted = {
  kind: EmailKind;
  vendor: string | null;
  plan: string | null;
  amount: number | null;
  currency: string | null; // ISO 4217
  cycle: Cycle;
  charge_date: string | null; // YYYY-MM-DD
  next_date: string | null; // next billing / trial end / price effective date
  evidence: string | null; // short quote from the email that justifies amount
  confidence: number; // 0..1
};

export type ExtractedEmail = {
  email: RawEmail;
  data: Extracted;
  extractor: "gemini" | "rules";
  error?: string;
};

export type BankTxn = { date: string; amount: number };

export type BankStream = {
  id: string;
  merchant: string; // as it appears on the statement
  vendor?: string; // who it really is, identified by AI or rules
  vendorBy?: "gemini" | "rules";
  vendorWhy?: string;
  domain?: string | null;
  store?: string | null; // app store that billed it (Google Play, Apple); split per app by amount
  currency: string;
  cycle: Cycle;
  last_amount: number;
  last_date: string;
  predicted_next?: string | null;
  txns: BankTxn[];
};

export type Status =
  | "matched"
  | "price_hike"
  | "trial_converted"
  | "ghost_charge"
  | "missed_payment"
  | "receipt_only";

export type FxInfo = { ngnPerUsd: number; rates: Record<string, number>; source: string; asOf: string };

export type Reconciled = {
  id: string;
  name: string;
  status: Status;
  reasons: string[]; // human-readable trace of why the engine decided this
  matchScore: number | null;
  expected: { amount: number; currency: string; cycle: Cycle } | null;
  charged: { amount: number; currency: string; date: string } | null;
  chargedInExpectedCcy: number | null;
  gapPct: number | null;
  monthlyNgn: number; // contribution to monthly spend, 0 if not being charged
  emailIds: string[];
  streamId: string | null;
  domain?: string | null;
  nextDate: string | null;
};

export type PipelineResult = {
  meta: {
    inbox: "demo" | "gmail" | "none";
    bank: "demo" | "plaid" | "csv" | "none";
    extractor: "gemini" | "rules" | "mixed";
    model: string | null;
    fx: FxInfo;
    tolerance: number;
    warnings: string[];
    statement?: { rows: number; skipped: number; vendorsBy: string };
    stopped?: string[];
  };
  emails: ExtractedEmail[];
  streams: BankStream[];
  items: Reconciled[];
  totals: { monthlyNgn: number; monthlyUsd: number; active: number; flagged: number; leakNgn: number };
};
