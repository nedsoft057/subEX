import { NextResponse } from "next/server";
import { clearGmailCookies } from "@/lib/gauth";

export async function POST() {
  const res = NextResponse.json({ ok: true });
  clearGmailCookies(res);
  res.cookies.delete("cc_plaid");
  return res;
}
