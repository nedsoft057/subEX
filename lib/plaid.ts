import { Configuration, PlaidApi, PlaidEnvironments, Products, type Transaction } from "plaid";
import type { BankStream, Cycle } from "./types";

export function plaidReady() {
  return Boolean(process.env.PLAID_CLIENT_ID && process.env.PLAID_SECRET);
}

function client() {
  return new PlaidApi(
    new Configuration({
      basePath: PlaidEnvironments.sandbox,
      baseOptions: {
        headers: { "PLAID-CLIENT-ID": process.env.PLAID_CLIENT_ID!, "PLAID-SECRET": process.env.PLAID_SECRET! },
      },
    }),
  );
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Sandbox only: creates a test Item server-side (skipping the Link UI) with
// Plaid's "dynamic transactions" test user, which has realistic recurring data.
export async function createSandboxItem(): Promise<string> {
  const c = client();
  const pt = await c.sandboxPublicTokenCreate({
    institution_id: "ins_109508",
    initial_products: [Products.Transactions],
    options: { override_username: "user_transactions_dynamic", override_password: "pass_good" },
  });
  const ex = await c.itemPublicTokenExchange({ public_token: pt.data.public_token });
  return ex.data.access_token;
}

function cycleOf(f: string): Cycle {
  if (f === "WEEKLY" || f === "BIWEEKLY") return "weekly";
  if (f === "MONTHLY" || f === "SEMI_MONTHLY") return "monthly";
  if (f === "ANNUALLY") return "yearly";
  return "unknown";
}

export async function fetchStreams(accessToken: string): Promise<BankStream[]> {
  const c = client();

  // Recurring detection needs transactions to be pulled at least once.
  const txById = new Map<string, Transaction>();
  let cursor: string | undefined;
  for (let i = 0; i < 8; i++) {
    const r = await c.transactionsSync({ access_token: accessToken, cursor, count: 500 });
    r.data.added.forEach((t) => txById.set(t.transaction_id, t));
    cursor = r.data.next_cursor;
    if (!r.data.has_more) {
      if (txById.size > 0) break;
      await sleep(1500); // new Items take a moment to populate
    }
  }

  let streams;
  for (let i = 0; i < 6; i++) {
    try {
      streams = (await c.transactionsRecurringGet({ access_token: accessToken })).data.outflow_streams;
      break;
    } catch (e: unknown) {
      const code = (e as { response?: { data?: { error_code?: string } } }).response?.data?.error_code;
      if (code !== "PRODUCT_NOT_READY") throw e;
      await sleep(2000);
    }
  }
  if (!streams) throw new Error("Plaid recurring data not ready yet, try again in a minute");

  return streams
    .filter((s) => s.is_active)
    .map((s) => ({
      id: s.stream_id,
      merchant: s.merchant_name || s.description,
      currency: s.last_amount.iso_currency_code || "USD",
      cycle: cycleOf(s.frequency),
      last_amount: Math.abs(s.last_amount.amount ?? 0),
      last_date: s.last_date,
      predicted_next: s.predicted_next_date ?? null,
      txns: s.transaction_ids
        .map((id) => txById.get(id))
        .filter((t): t is Transaction => Boolean(t))
        .map((t) => ({ date: t.date, amount: Math.abs(t.amount) })),
    }));
}
