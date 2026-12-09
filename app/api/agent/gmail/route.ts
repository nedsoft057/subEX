import { NextRequest, NextResponse } from "next/server";
import { sendMail, threadReplies } from "@/lib/gmail";
import { gmailToken, setGmailCookies } from "@/lib/gauth";

export const dynamic = "force-dynamic";

// Sends only what the user approved in the UI, and reads replies on that thread.
export async function POST(req: NextRequest) {
  const { token, fresh } = await gmailToken(req);
  const done = (r: NextResponse) => (fresh && setGmailCookies(r, fresh), r);
  if (!token) return NextResponse.json({ error: "Connect Gmail first." }, { status: 401 });
  const b = (await req.json()) as { op: "send"; to: string; subject: string; body: string; threadId?: string; inReplyTo?: string } | { op: "replies"; threadId: string };
  try {
    if (b.op === "send") {
      if (!/^[^\s@<>]+@[^\s@<>]+\.[a-z]{2,}$/i.test(b.to || "")) return NextResponse.json({ error: "Enter a valid support email address." }, { status: 400 });
      return done(NextResponse.json(await sendMail(token, b)));
    }
    if (b.op === "replies") return done(NextResponse.json({ replies: await threadReplies(token, b.threadId) }));
    return NextResponse.json({ error: "unknown op" }, { status: 400 });
  } catch (e) {
    const m = String((e as Error).message);
    const msg = m === "GMAIL_AUTH" ? "Gmail session expired. Connect Gmail again." : m === "GMAIL_SCOPE" ? "Gmail was connected without send permission. Disconnect and connect again." : m;
    return NextResponse.json({ error: msg }, { status: m.startsWith("GMAIL") ? 401 : 500 });
  }
}
