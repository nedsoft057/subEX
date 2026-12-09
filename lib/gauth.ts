// Gmail tokens live only in httpOnly cookies. The access token lasts an hour;
// the refresh token (30 days) quietly gets a new one so Gmail stays connected.
import type { NextRequest, NextResponse } from "next/server";
import { refreshAccess } from "./gmail";

const opts = (maxAge: number) => ({ httpOnly: true, secure: true, sameSite: "lax" as const, maxAge, path: "/" });

export function setGmailCookies(res: NextResponse, tok: { access_token: string; expires_in: number; scope?: string; refresh_token?: string }) {
  res.cookies.set("cc_gmail", tok.access_token, opts(Math.min(tok.expires_in, 3500)));
  if (tok.scope) res.cookies.set("cc_gsend", tok.scope.includes("gmail.send") ? "1" : "0", opts(60 * 60 * 24 * 30));
  if (tok.refresh_token) res.cookies.set("cc_grefresh", tok.refresh_token, opts(60 * 60 * 24 * 30));
}

export function clearGmailCookies(res: NextResponse) {
  for (const c of ["cc_gmail", "cc_gsend", "cc_grefresh"]) res.cookies.delete(c);
}

export const gmailLinked = (req: NextRequest) => Boolean(req.cookies.get("cc_gmail")?.value || req.cookies.get("cc_grefresh")?.value);

/** A working access token, refreshing if needed. `fresh` is set when a new token was minted. */
export async function gmailToken(req: NextRequest, force = false) {
  const cur = req.cookies.get("cc_gmail")?.value;
  if (cur && !force) return { token: cur };
  const r = req.cookies.get("cc_grefresh")?.value;
  if (!r) return { token: force ? undefined : cur };
  const tok = await refreshAccess(r);
  return tok ? { token: tok.access_token, fresh: tok } : { token: undefined };
}
