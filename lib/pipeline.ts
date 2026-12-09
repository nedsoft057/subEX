import inbox from "@/data/demo/inbox.json";
import type { BankStream, PipelineResult, RawEmail } from "./types";
import { getFx, convert } from "./fx";
import { extractAll } from "./extract";
import { geminiModel, geminiReady } from "./llm";
import { leakNgn, reconcile } from "./reconcile";
import { demoStreams } from "./demo-bank";
import { fetchReceipts } from "./gmail";
import { createSandboxItem, fetchStreams } from "./plaid";
import { streamsFromStatement } from "./statement";

export type RunOpts = {
  inbox: "demo" | "gmail";
  bank: "demo" | "plaid" | "csv";
  csv?: string;
  gmailToken?: string;
  plaidToken?: string;
  today?: string;
};

export async function runPipeline(o: RunOpts): Promise<PipelineResult & { newPlaidToken?: string }> {
  const warnings: string[] = [];
  const fx = await getFx();
  const tolerance = Number(process.env.FX_TOLERANCE || 0.06);

  let emails: RawEmail[] = inbox as RawEmail[];
  let inboxSrc: "demo" | "gmail" = "demo";
  if (o.inbox === "gmail" && o.gmailToken) {
    emails = await fetchReceipts(o.gmailToken);
    inboxSrc = "gmail";
    if (!emails.length) warnings.push("Gmail returned no receipt-like emails in the last 6 months.");
  }

  let streams: BankStream[] = demoStreams(fx);
  let bankSrc: "demo" | "plaid" | "csv" = "demo";
  let newPlaidToken: string | undefined;
  if (o.bank === "plaid") {
    const token = o.plaidToken || (newPlaidToken = await createSandboxItem());
    streams = await fetchStreams(token);
    bankSrc = "plaid";
    if (inboxSrc === "demo")
      warnings.push("Plaid sandbox merchants are synthetic US test data, so most will show as ghost charges against the demo inbox. Connect Gmail or use the demo card to see matches.");
  }

  let statement: { rows: number; skipped: number; vendorsBy: string } | undefined;
  if (o.bank === "csv") {
    if (!o.csv) throw new Error("No statement uploaded");
    const r = await streamsFromStatement(o.csv);
    streams = r.streams;
    bankSrc = "csv";
    statement = { rows: r.rows, skipped: r.skipped, vendorsBy: r.extractor };
    if (r.vendorError) warnings.push(`Vendor identification fell back to rules: ${r.vendorError}`);
    if (!streams.length) warnings.push("No recurring charges found in that statement.");
  }

  const extracted = await extractAll(emails);
  const used = new Set(extracted.map((e) => e.extractor));
  const failed = extracted.filter((e) => e.error);
  if (failed.length) warnings.push(`${failed.length} email(s) fell back to the rule-based extractor: ${failed[0].error}`);

  const items = reconcile(extracted, streams, fx, tolerance, o.today);
  const monthlyNgn = items.reduce((s, i) => s + i.monthlyNgn, 0);
  return {
    meta: {
      inbox: inboxSrc,
      bank: bankSrc,
      extractor: used.size > 1 ? "mixed" : used.has("gemini") ? "gemini" : "rules",
      model: geminiReady() ? geminiModel() : null,
      fx,
      tolerance,
      warnings,
      statement,
    },
    emails: extracted,
    streams,
    items,
    totals: {
      monthlyNgn,
      monthlyUsd: convert(monthlyNgn, "NGN", "USD", fx) ?? 0,
      active: items.filter((i) => i.monthlyNgn > 0).length,
      flagged: items.filter((i) => ["price_hike", "ghost_charge", "trial_converted", "missed_payment"].includes(i.status)).length,
      leakNgn: leakNgn(items, fx),
    },
    newPlaidToken,
  };
}
