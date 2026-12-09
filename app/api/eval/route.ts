import { NextResponse } from "next/server";
import { runExtractEval, runVendorEval } from "@/lib/evalcore";
import { geminiReady } from "@/lib/llm";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Runs the AI side of the eval live (about 5 Gemini requests).
export async function POST() {
  if (!geminiReady()) return NextResponse.json({ error: "GEMINI_API_KEY is not set on this deployment." }, { status: 400 });
  try {
    const [gemini, vendors] = await Promise.all([runExtractEval("gemini"), runVendorEval("gemini")]);
    return NextResponse.json({ ranAt: new Date().toISOString(), gemini, vendors });
  } catch (e) {
    return NextResponse.json({ error: String((e as Error).message || e) }, { status: 500 });
  }
}
