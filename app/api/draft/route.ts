import { NextRequest, NextResponse } from "next/server";
import { draftFor } from "@/lib/draft";
import type { Reconciled } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const { items } = (await req.json()) as { items: Reconciled[] };
  if (!Array.isArray(items) || items.length > 12) return NextResponse.json({ error: "send 1 to 12 items" }, { status: 400 });
  const drafts = await Promise.all(items.map(async (it) => ({ id: it.id, ...(await draftFor(it)) })));
  return NextResponse.json({ drafts });
}
