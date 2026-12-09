import inbox from "@/data/demo/inbox.json";
import type { BankStream, PipelineResult, RawEmail } from "./types";
import { getFx, convert } from "./fx";
import { extractAll } from "./extract";
import { geminiModel, geminiReady, setAiDeadline } from "./llm";
import { leakNgn, reconcile } from "./reconcile";
import { demoStreams } from "./demo-bank";
import { fetchReceipts } from "./gmail";
import { createSandboxItem, fetchStreams } from "./plaid";
import { streamsFromStatement } from "./statement";

export type RunOpts = {
  inbox: "demo" | "gmail" | "none";
  bank: "demo" | "plaid" | "csv" | "none";
  csv?: string;
  gmailToken?: string;
  plaidToken?: string;
  today?: string;
};

export async function runPipeline(o: RunOpts): Promise<PipelineResult & { newPlaidToken?: string }> {
  const warnings: string[] = [];
  setAiDeadline(Date.now() + 46_000);
  // the statement's vendor ID runs while Gmail is fetched and read
  const stmtP = o.bank === "csv" && o.csv ? streamsFromStatement(o.csv) : null;
  stmtP?.catch(() => {});
  const fx = await getFx();
  const tolerance = Number(process.env.FX_TOLERANCE || 0.06);

  let emails: RawEmail[] = o.inbox === "demo" ? (inbox as RawEmail[]) : [];
  let inboxSrc: "demo" | "gmail" | "none" = o.inbox === "demo" ? "demo" : "none";
  if (o.inbox === "gmail") {
    if (!o.gmailToken) throw new Error("GMAIL_AUTH");
    emails = await fetchReceipts(o.gmailToken);
    inboxSrc = "gmail";
    if (!emails.length) warnings.push("Gmail returned no receipt-like emails in the last 6 months.");
  }

  let streams: BankStream[] = o.bank === "demo" ? demoStreams(fx) : [];
  let bankSrc: "demo" | "plaid" | "csv" | "none" = o.bank === "demo" ? "demo" : "none";
  let newPlaidToken: string | undefined;
  if (o.bank === "plaid") {
    const token = o.plaidToken || (newPlaidToken = await createSandboxItem());
    streams = await fetchStreams(token);
    bankSrc = "plaid";
    warnings.push("Plaid is running in sandbox, so these charges are Plaid's synthetic test bank, not your account.");
  }

  const extracted = await extractAll(emails);
  let vendorErr: string | undefined;
  let statement: { rows: number; skipped: number; vendorsBy: string } | undefined;
  if (o.bank === "csv") {
    if (!o.csv) throw new Error("No statement uploaded");
    const r = await stmtP!;
    streams = r.streams;
    bankSrc = "csv";
    statement = { rows: r.rows, skipped: r.skipped, vendorsBy: r.extractor };
    if (r.vendorError) vendorErr = r.vendorError;
    if (!streams.length) warnings.push("No recurring charges found in that statement.");
    if (r.stopped.length) warnings.push(`Hidden because the charges stopped before your statement ends: ${r.stopped.join(", ")}.`);
  }

  const used = new Set(extracted.map((e) => e.extractor));
  const failed = extracted.filter((e) => e.error);
  if (vendorErr && !failed.length)
    warnings.push(`Gemini was ${/limit|429/i.test(vendorErr) ? "at its free-tier limit" : "busy"}, so a few statement merchants were named by the basic rules. Tap Run again in a minute to retry them with AI.`);
  if (failed.length)
    warnings.push(
      `Gemini was ${/busy|503/i.test(failed[0].error || "") ? "busy" : /limit|429/i.test(failed[0].error || "") ? "at its free-tier limit" : "unavailable"}, so ${failed.length} of ${extracted.length} emails${vendorErr ? " and some statement merchants" : ""} were read by the basic rules and may be less accurate. Tap Run again in a minute to retry them with AI.`,
    );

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
      flagged: items.filter((i) => ["price_hike", "trial_converted", "missed_payment", ...(inboxSrc !== "none" ? ["ghost_charge"] : [])].includes(i.status)).length,
      leakNgn: leakNgn(items, fx, inboxSrc !== "none"),
    },
    newPlaidToken,
  };
}
