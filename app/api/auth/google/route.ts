import { NextRequest, NextResponse } from "next/server";
import { randomBytes } from "crypto";
import { authUrl, googleReady } from "@/lib/gmail";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  if (!googleReady()) return NextResponse.redirect(new URL("/app?error=gmail_not_configured", req.url));
  const state = randomBytes(16).toString("hex");
  const res = NextResponse.redirect(authUrl(req.nextUrl.origin, state));
  res.cookies.set("cc_state", state, { httpOnly: true, secure: true, sameSite: "lax", maxAge: 600, path: "/" });
  return res;
}
