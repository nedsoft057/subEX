// Server side: the AI agent that writes the opening message, reads each support
// reply and decides the next move. Falls back to the rules in case.ts.
import { gemini, geminiReady } from "./llm";
import { nextRules, openingRules, readRules, type Case, type CaseKind, type Facts, type Read } from "./case";

const RULES = `You are subEX's billing agent acting for one consumer. You write to a company's customer support.
Hard rules:
- Use ONLY the facts given. Never invent prices, loyalty rates, account numbers, dates, ticket numbers or policies.
- Never threaten legal action or chargebacks. Firm, polite, short (under 120 words). Plain text. No em dashes. No placeholders like [Name].
- Sign off with "Thank you." only.
- The user approves every message before it is sent, so write it ready to send.`;

export async function openCase(f: Facts, kind: CaseKind): Promise<{ subject: string; body: string; by: "gemini" | "rules" }> {
  if (!geminiReady()) return { ...openingRules(f, kind), by: "rules" };
  const goal =
    kind === "negotiate"
      ? "Keep the subscription at a fair price. Mention how long they have been a customer and the exact old and new price. Ask them to restore the old price or share any loyalty or retention offer. Fall back to asking how to cancel at period end."
      : f.status === "trial_converted"
        ? "The free trial converted to paid without the user using it. Ask to cancel now and refund that charge."
        : f.status === "ghost_charge"
          ? "The user does not recognise this recurring charge. Ask which account it belongs to, and to cancel and refund if unauthorised."
          : "Cancel the subscription at the end of the billing period and confirm by email.";
  try {
    const text = await gemini(`Goal: ${goal}\n\nFacts:\n${JSON.stringify(f, null, 1)}\n\nReturn JSON {"subject": string, "body": string}.`, { system: RULES, json: true, temperature: 0.3 });
    const j = JSON.parse(text) as { subject?: string; body?: string };
    if (!j.subject || !j.body) throw new Error("empty");
    return { subject: j.subject, body: j.body.replace(/—/g, ","), by: "gemini" };
  } catch {
    return { ...openingRules(f, kind), by: "rules" };
  }
}

const READ_SCHEMA = {
  type: "OBJECT",
  properties: {
    kind: { type: "STRING", enum: ["offer", "refusal", "stall", "resolved", "needs_info", "other"] },
    summary: { type: "STRING" },
    offer: { type: "STRING", nullable: true },
    recommend: { type: "STRING", enum: ["accept", "counter", "escalate", "cancel", "close", "reply", "wait"] },
    why: { type: "STRING" },
    subject: { type: "STRING" },
    body: { type: "STRING", nullable: true },
  },
  required: ["kind", "summary", "offer", "recommend", "why", "subject", "body"],
};

export async function nextStep(c: Case, reply: string): Promise<{ read: Read; draft: { subject: string; body: string } | null; by: "gemini" | "rules" }> {
  if (geminiReady()) {
    try {
      const thread = c.messages.map((m) => `${m.role === "agent" ? "USER (sent by subEX)" : "SUPPORT"}: ${m.body}`).join("\n\n---\n\n");
      const text = await gemini(
        `Case: ${c.kind === "negotiate" ? "negotiate a price increase, user wants to keep the service at a fair price" : "cancel / refund"}.
Facts: ${JSON.stringify(c.facts)}

Thread so far:
${thread}

New reply from SUPPORT:
${reply}

1. Classify the new reply (kind), summarise it in one sentence, and copy any concrete offer verbatim (offer).
2. Recommend the next move. Accept an offer that restores the old price or cuts at least 15% for a meaningful period; counter a weak offer once; escalate a first refusal to the retention team; cancel after a second refusal when negotiating; wait (body null) when support gave a timeline or ticket and nothing needs saying; close when resolved.
3. Write the next message (body), or null if nothing should be sent. Subject starts with "Re: ".`,
        { system: RULES, json: true, schema: READ_SCHEMA, temperature: 0.2 },
      );
      const j = JSON.parse(text) as Read & { subject: string; body: string | null };
      const read: Read = { kind: j.kind, summary: j.summary, offer: j.offer, recommend: j.recommend, why: j.why, by: "gemini" };
      return { read, draft: j.body ? { subject: j.subject, body: j.body.replace(/—/g, ",") } : null, by: "gemini" };
    } catch {
      /* fall through */
    }
  }
  const read = readRules(reply);
  return { read, draft: nextRules(c, read), by: "rules" };
}
