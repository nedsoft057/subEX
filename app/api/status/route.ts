import { NextRequest, NextResponse } from "next/server";
import { checkGemini, geminiModel, geminiReady } from "@/lib/llm";
import { googleReady } from "@/lib/gmail";
import { plaidReady } from "@/lib/plaid";
import { gmailLinked } from "@/lib/gauth";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  // no network calls by default so the dashboard opens instantly; ?ai=1 does the full key check
  const ai = req.nextUrl.searchParams.get("ai") ? await checkGemini() : { model: geminiReady() ? geminiModel() : null, error: null };
  return NextResponse.json({
    gemini: ai.model,
    geminiError: ai.error,
    google: googleReady(),
    gmailConnected: gmailLinked(req),
    gmailSend: req.cookies.get("cc_gsend")?.value === "1",
    plaid: plaidReady(),
  });
}
