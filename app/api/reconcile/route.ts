import { NextRequest, NextResponse } from "next/server";
import { runPipeline } from "@/lib/pipeline";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const { inbox = "demo", bank = "demo", csv } = (await req.json().catch(() => ({}))) as { inbox?: "demo" | "gmail"; bank?: "demo" | "plaid" | "csv"; csv?: string };
  if (csv && csv.length > 2_000_000) return NextResponse.json({ error: "Statement is too large (2 MB max)." }, { status: 413 });
  const gmailToken = req.cookies.get("cc_gmail")?.value;
  const plaidToken = req.cookies.get("cc_plaid")?.value;
  try {
    const result = await runPipeline({ inbox: inbox === "gmail" && gmailToken ? "gmail" : "demo", bank, csv, gmailToken, plaidToken });
    const { newPlaidToken, ...body } = result;
    const res = NextResponse.json(body);
    if (newPlaidToken) res.cookies.set("cc_plaid", newPlaidToken, { httpOnly: true, secure: true, sameSite: "lax", maxAge: 60 * 60 * 24 * 7, path: "/" });
    return res;
  } catch (e) {
    const msg = String((e as Error).message || e);
    const res = NextResponse.json({ error: msg === "GMAIL_AUTH" ? "Gmail session expired. Connect Gmail again." : msg }, { status: 500 });
    if (msg === "GMAIL_AUTH") res.cookies.delete("cc_gmail");
    return res;
  }
}
