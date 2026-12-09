import { NextRequest, NextResponse } from "next/server";
import { exchangeCode } from "@/lib/gmail";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const code = req.nextUrl.searchParams.get("code");
  const state = req.nextUrl.searchParams.get("state");
  if (!code || !state || state !== req.cookies.get("cc_state")?.value) {
    return NextResponse.redirect(new URL("/?error=gmail_denied", req.url));
  }
  try {
    const tok = await exchangeCode(code, req.nextUrl.origin);
    const res = NextResponse.redirect(new URL("/?inbox=gmail", req.url));
    // Read-only token, kept only in an httpOnly cookie, never stored server side.
    res.cookies.set("cc_gmail", tok.access_token, { httpOnly: true, secure: true, sameSite: "lax", maxAge: Math.min(tok.expires_in, 3600), path: "/" });
    res.cookies.delete("cc_state");
    return res;
  } catch {
    return NextResponse.redirect(new URL("/?error=gmail_token", req.url));
  }
}
