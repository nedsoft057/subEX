import { NextRequest, NextResponse } from "next/server";
import { checkGemini } from "@/lib/llm";
import { googleReady } from "@/lib/gmail";
import { plaidReady } from "@/lib/plaid";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const ai = await checkGemini();
  return NextResponse.json({
    gemini: ai.model,
    geminiError: ai.error,
    google: googleReady(),
    gmailConnected: Boolean(req.cookies.get("cc_gmail")?.value),
    gmailSend: req.cookies.get("cc_gsend")?.value === "1",
    plaid: plaidReady(),
  });
}
