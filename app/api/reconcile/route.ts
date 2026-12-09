import { NextRequest, NextResponse } from "next/server";
import { runPipeline, type RunOpts } from "@/lib/pipeline";
import { gmailToken, setGmailCookies, clearGmailCookies } from "@/lib/gauth";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const { inbox = "demo", bank = "demo", csv } = (await req.json().catch(() => ({}))) as { inbox?: RunOpts["inbox"]; bank?: RunOpts["bank"]; csv?: string };
  if (csv && csv.length > 4_000_000) return NextResponse.json({ error: "That statement is too big. Try a shorter date range." }, { status: 413 });
  const plaidToken = req.cookies.get("cc_plaid")?.value;
  let g = inbox === "gmail" ? await gmailToken(req) : { token: undefined as string | undefined };
  const run = (o: Partial<RunOpts>) => runPipeline({ inbox, bank, csv, gmailToken: g.token, plaidToken, ...o });
  let gmailLost = false;
  try {
    let result;
    try {
      result = await run({});
    } catch (e) {
      if (String((e as Error).message) !== "GMAIL_AUTH") throw e;
      // access token died early: refresh once, else carry on without the inbox
      g = await gmailToken(req, true);
      if (g.token) result = await run({ gmailToken: g.token });
      else if (bank !== "none") {
        gmailLost = true;
        result = await run({ inbox: "none" });
      } else throw e;
    }
    const { newPlaidToken, ...body } = result;
    const res = NextResponse.json({ ...body, gmailLost });
    if ("fresh" in g && g.fresh) setGmailCookies(res, g.fresh);
    if (gmailLost) clearGmailCookies(res);
    if (newPlaidToken) res.cookies.set("cc_plaid", newPlaidToken, { httpOnly: true, secure: true, sameSite: "lax", maxAge: 60 * 60 * 24 * 7, path: "/" });
    return res;
  } catch (e) {
    const msg = String((e as Error).message || e);
    const auth = msg === "GMAIL_AUTH";
    const res = NextResponse.json({ error: auth ? "GMAIL_AUTH" : "Something went wrong. Tap Run again." , detail: auth ? undefined : msg.slice(0, 200) }, { status: auth ? 401 : 500 });
    if (auth) clearGmailCookies(res);
    return res;
  }
}
