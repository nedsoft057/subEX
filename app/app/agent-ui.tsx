"use client";

import { useEffect, useRef, useState } from "react";
import type { Case, Msg, Read } from "@/lib/case";
import { DEMO_REPLIES } from "@/lib/case";
import { Logo } from "../components";

const KEY = "subex.cases.v1";

export function loadCases(): Case[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) || "[]");
  } catch {
    return [];
  }
}
export function saveCases(c: Case[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(c));
  } catch {
    /* storage unavailable */
  }
}

const uid = () => Math.random().toString(36).slice(2, 10);
const now = () => new Date().toISOString();
const time = (iso: string) => new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

const READ_LABEL: Record<Read["kind"], string> = {
  offer: "Offer",
  refusal: "Refusal",
  stall: "Holding",
  resolved: "Resolved",
  needs_info: "Needs info",
  other: "Unclear",
};
const NEXT_LABEL: Record<Read["recommend"], string> = {
  accept: "Accept the offer",
  counter: "Counter once",
  escalate: "Ask for the retention team",
  cancel: "Cancel",
  close: "Close the case",
  reply: "Reply",
  wait: "Wait for them",
};

export function stateLabel(c: Case) {
  if (c.state === "resolved") return "Resolved";
  if (c.state === "closed") return "Closed";
  const last = c.messages[c.messages.length - 1];
  if (last?.role === "agent" && last.status === "draft") return "Draft ready";
  return c.kind === "negotiate" ? "Negotiating" : "Cancelling";
}

export function CaseDrawer({
  c,
  gmailSend,
  onChange,
  onClose,
}: {
  c: Case;
  gmailSend: boolean;
  onChange: (c: Case) => void;
  onClose: () => void;
}) {
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const last = c.messages[c.messages.length - 1];
  const draft = last?.role === "agent" && last.status === "draft" ? last : null;
  const supportCount = c.messages.filter((m) => m.role === "support").length;
  const demo = DEMO_REPLIES[c.kind][supportCount];
  const lastRead = [...c.messages].reverse().find((m) => m.read)?.read;

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [c.messages.length]);

  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);

  const patchDraft = (p: Partial<Msg>) => onChange({ ...c, messages: c.messages.map((m) => (m.id === draft?.id ? { ...m, ...p } : m)) });

  async function send(via: "gmail" | "manual") {
    if (!draft) return;
    setErr(null);
    if (via === "gmail") {
      setBusy("send");
      try {
        const lastSupport = [...c.messages].reverse().find((m) => m.role === "support") as (Msg & { messageId?: string }) | undefined;
        const r = await fetch("/api/agent/gmail", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ op: "send", to: c.to, subject: draft.subject, body: draft.body, threadId: c.threadId, inReplyTo: lastSupport?.messageId }),
        });
        const j = await r.json();
        if (!r.ok) throw new Error(j.error);
        onChange({ ...c, threadId: j.threadId, state: c.state === "resolved" ? "resolved" : "waiting", messages: c.messages.map((m) => (m.id === draft.id ? { ...m, status: "sent", via: "gmail", at: now() } : m)) });
      } catch (e) {
        setErr(String((e as Error).message));
      } finally {
        setBusy(null);
      }
      return;
    }
    navigator.clipboard?.writeText(`${draft.subject}\n\n${draft.body}`);
    onChange({ ...c, state: c.state === "resolved" ? "resolved" : "waiting", messages: c.messages.map((m) => (m.id === draft.id ? { ...m, status: "sent", via: "manual", at: now() } : m)) });
  }

  async function readReply(text: string, via: Msg["via"], messageId?: string) {
    setBusy("read");
    setErr(null);
    const support: Msg & { messageId?: string } = { id: uid(), role: "support", body: text.trim(), at: now(), via, messageId };
    const withReply = { ...c, messages: [...c.messages, support] };
    onChange(withReply);
    try {
      const r = await fetch("/api/agent", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "next", case: c, reply: text }) });
      const j = (await r.json()) as { read: Read; draft: { subject: string; body: string } | null; by: "gemini" | "rules"; error?: string };
      if (!r.ok) throw new Error(j.error);
      const msgs = withReply.messages.map((m) => (m.id === support.id ? { ...m, read: j.read } : m));
      if (j.draft) msgs.push({ id: uid(), role: "agent", subject: j.draft.subject, body: j.draft.body, at: now(), status: "draft", by: j.by });
      const resolved = j.read.kind === "resolved" || j.read.recommend === "close";
      onChange({ ...withReply, messages: msgs, state: resolved && !j.draft ? "resolved" : resolved ? "resolved" : j.draft ? "drafting" : "waiting" });
      setReply("");
    } catch (e) {
      setErr(String((e as Error).message));
    } finally {
      setBusy(null);
    }
  }

  async function checkGmail() {
    if (!c.threadId) return;
    setBusy("check");
    setErr(null);
    try {
      const r = await fetch("/api/agent/gmail", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "replies", threadId: c.threadId }) });
      const j = (await r.json()) as { replies: { id: string; body: string; messageId: string }[]; error?: string };
      if (!r.ok) throw new Error(j.error);
      const seen = new Set(c.messages.map((m) => m.id));
      const fresh = j.replies.filter((x) => !seen.has(x.id) && !c.messages.some((m) => m.body === x.body));
      if (!fresh.length) setErr("No new reply from support yet.");
      else await readReply(fresh[fresh.length - 1].body, "gmail", fresh[fresh.length - 1].messageId);
    } catch (e) {
      setErr(String((e as Error).message));
    } finally {
      setBusy(null);
    }
  }

  const f = c.facts;
  return (
    <>
      <div className="scrim2" onClick={onClose} />
      <aside className="drawer case" role="dialog" aria-label={`${c.vendor} case`}>
        <div className="dr-head">
          <div>
            <span className={"pill " + (c.kind === "negotiate" ? "t-violet" : "t-red")}>
              <i />
              {c.kind === "negotiate" ? "Negotiation" : "Cancellation"} · {stateLabel(c)}
            </span>
            <h3 className="dr-title">
              <Logo name={c.vendor} alt={f.descriptor} size={34} />
              {c.vendor}
            </h3>
          </div>
          <button className="x2" aria-label="Close" onClick={onClose}>
            ✕
          </button>
        </div>

        <div className="facts">
          {f.oldPrice && (
            <span>
              <small>Was</small>
              {f.oldPrice}
            </span>
          )}
          {f.newPrice && (
            <span>
              <small>Now charged</small>
              {f.newPrice}
            </span>
          )}
          {f.customerSince && (
            <span>
              <small>Customer since</small>
              {f.customerSince}
            </span>
          )}
          {f.payments > 0 && (
            <span>
              <small>Payments</small>
              {f.payments}
            </span>
          )}
        </div>
        <p className="by2">The agent only uses these facts. It never invents prices, rates or ticket numbers.</p>

        <label className="to-row">
          <span>To</span>
          <input value={c.to} placeholder="support@company.com (from their help page)" onChange={(e) => onChange({ ...c, to: e.target.value.trim() })} />
        </label>

        <div className="thread">
          {c.messages.map((m) => (
            <div key={m.id} className={"bubble " + m.role + (m.status === "draft" ? " draft" : "")}>
              <div className="b-meta">
                <span>{m.role === "agent" ? (m.status === "draft" ? "Agent draft, waiting for you" : `You, sent ${m.via === "gmail" ? "via Gmail" : "manually"}`) : `${c.vendor} support${m.via === "demo" ? " (demo reply)" : ""}`}</span>
                <span>{time(m.at)}</span>
              </div>
              {m.status === "draft" ? (
                <>
                  <input className="b-subj-in" value={m.subject || ""} onChange={(e) => patchDraft({ subject: e.target.value })} />
                  <textarea value={m.body} rows={Math.min(12, m.body.split("\n").length + 2)} onChange={(e) => patchDraft({ body: e.target.value })} />
                </>
              ) : (
                <>
                  {m.subject && <b className="b-subj">{m.subject}</b>}
                  <p>{m.body}</p>
                </>
              )}
              {m.read && (
                <div className={"read-chip k-" + m.read.kind}>
                  <div>
                    <span className="spark" /> <b>subEX read this:</b> {READ_LABEL[m.read.kind]}
                    {m.read.offer ? ` · ${m.read.offer}` : ""}
                  </div>
                  <div>{m.read.summary}</div>
                  <div className="rc-next">
                    Next move: <b>{NEXT_LABEL[m.read.recommend]}</b>. {m.read.why}
                  </div>
                </div>
              )}
              {m.by && m.role === "agent" && <small className="by2">{m.by === "gemini" ? "Written by Gemini" : "Written by rules (no AI key)"}</small>}
            </div>
          ))}
          <div ref={endRef} />
        </div>

        {err && <div className="note err">{err}</div>}

        {c.state === "resolved" && (
          <div className="resolved-banner">
            <b>Case resolved.</b> {lastRead?.offer ? `Outcome: ${lastRead.offer}.` : lastRead?.summary}
            {draft && " Send the thank-you note to get it in writing."}
          </div>
        )}

        {draft ? (
          <div className="case-actions">
            {gmailSend ? (
              <button className="btn-dark2" disabled={!!busy || !c.to} onClick={() => send("gmail")} title={c.to ? "" : "Add the support email first"}>
                {busy === "send" ? "Sending…" : "Approve and send from Gmail"}
              </button>
            ) : null}
            <button className={gmailSend ? "btn-ghost" : "btn-dark2"} disabled={!!busy} onClick={() => send("manual")}>
              Copy and mark as sent
            </button>
            {!gmailSend && <small className="by2">Connect Gmail with send permission to send straight from here.</small>}
          </div>
        ) : c.state !== "resolved" && c.state !== "closed" ? (
          <div className="case-actions col">
            {lastRead?.recommend === "wait" && <div className="note">Waiting for {c.vendor}. {lastRead.why}</div>}
            {c.threadId && (
              <button className="btn-dark2" disabled={!!busy} onClick={checkGmail}>
                {busy === "check" ? "Checking Gmail…" : "Check Gmail for their reply"}
              </button>
            )}
            <textarea className="paste" rows={4} value={reply} placeholder={`Paste ${c.vendor} support's reply here`} onChange={(e) => setReply(e.target.value)} />
            <div className="row-btns2">
              <button className="btn-dark2" disabled={!!busy || !reply.trim()} onClick={() => readReply(reply, "manual")}>
                {busy === "read" ? "Reading…" : "Let the agent read it"}
              </button>
              {demo && (
                <button className="btn-ghost" disabled={!!busy} onClick={() => readReply(demo, "demo")}>
                  Use a demo reply
                </button>
              )}
            </div>
          </div>
        ) : null}
        <div className="case-foot">
          <small className="by2">Nothing is sent without your approval.</small>
          {c.state !== "closed" && c.state !== "resolved" && (
            <button className="linkish" onClick={() => onChange({ ...c, state: "closed" })}>
              Close case
            </button>
          )}
        </div>
      </aside>
    </>
  );
}

export function CasesList({ cases, onOpen, onClose }: { cases: Case[]; onOpen: (id: string) => void; onClose: () => void }) {
  return (
    <>
      <div className="scrim2" onClick={onClose} />
      <aside className="drawer" role="dialog" aria-label="Agent cases">
        <div className="dr-head">
          <div>
            <small>Agent</small>
            <h3>{cases.length ? `${cases.length} case${cases.length > 1 ? "s" : ""}` : "No cases yet"}</h3>
          </div>
          <button className="x2" aria-label="Close" onClick={onClose}>
            ✕
          </button>
        </div>
        {!cases.length && <p className="by2">Open any subscription, tell subEX whether you still use it, and start a negotiation or cancellation.</p>}
        {cases
          .slice()
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
          .map((c) => (
            <button key={c.id} className="case-row" onClick={() => onOpen(c.id)}>
              <Logo name={c.vendor} alt={c.facts.descriptor} size={34} />
              <span>
                <b>{c.vendor}</b>
                <small>
                  {c.kind === "negotiate" ? "Negotiation" : "Cancellation"} · {c.messages.length} message{c.messages.length > 1 ? "s" : ""}
                </small>
              </span>
              <span className={"pill " + (c.state === "resolved" ? "t-green" : c.state === "closed" ? "t-grey" : "t-violet")}>
                <i />
                {stateLabel(c)}
              </span>
            </button>
          ))}
      </aside>
    </>
  );
}
