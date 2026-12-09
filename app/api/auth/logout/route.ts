import { NextRequest, NextResponse } from "next/server";

export async function POST(req: NextRequest) {
  const res = NextResponse.json({ ok: true });
  res.cookies.delete("cc_gmail");
  res.cookies.delete("cc_plaid");
  res.cookies.delete("cc_gsend");
  return res;
}
