import { NextRequest, NextResponse } from "next/server";
import { nextStep, openCase } from "@/lib/agent";
import type { Case, CaseKind, Facts } from "@/lib/case";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function POST(req: NextRequest) {
  const body = (await req.json()) as { op: "open"; facts: Facts; kind: CaseKind } | { op: "next"; case: Case; reply: string };
  try {
    if (body.op === "open") return NextResponse.json(await openCase(body.facts, body.kind));
    if (body.op === "next") {
      if (!body.reply?.trim()) return NextResponse.json({ error: "Paste the support reply first." }, { status: 400 });
      return NextResponse.json(await nextStep(body.case, body.reply.slice(0, 6000)));
    }
    return NextResponse.json({ error: "unknown op" }, { status: 400 });
  } catch (e) {
    return NextResponse.json({ error: String((e as Error).message || e) }, { status: 500 });
  }
}
