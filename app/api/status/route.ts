import { NextRequest, NextResponse } from "next/server";
import { geminiModel, geminiReady } from "@/lib/llm";
import { googleReady } from "@/lib/gmail";
import { plaidReady } from "@/lib/plaid";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  return NextResponse.json({
    gemini: geminiReady() ? geminiModel() : null,
    google: googleReady(),
    gmailConnected: Boolean(req.cookies.get("cc_gmail")?.value),
    gmailSend: req.cookies.get("cc_gsend")?.value === "1",
    plaid: plaidReady(),
  });
}
