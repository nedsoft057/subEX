"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { PipelineResult, Reconciled, Status, ExtractedEmail } from "@/lib/types";

type Draft = { id: string; to: string; subject: string; body: string; by: string };
type Svc = { gemini: string | null; google: boolean; gmailConnected: boolean; plaid: boolean };

const LABEL: Record<Status, string> = {
  matched: "Healthy",
  price_hike: "Price hike",
  trial_converted: "Trial converted",
  ghost_charge: "Ghost charge",
  missed_payment: "Payment failed",
  receipt_only: "Not on this card",
};

const ACTIONABLE: Status[] = ["price_hike", "trial_converted", "ghost_charge", "missed_payment"];

function money(n: number | null | undefined, ccy = "NGN") {
  if (n == null) return "";
  const sym = ccy === "NGN" ? "₦" : ccy === "USD" ? "$" : ccy === "GBP" ? "£" : ccy === "EUR" ? "€" : ccy + " ";
  const dp = ccy === "NGN" ? 0 : 2;
  return sym + n.toLocaleString("en-US", { minimumFractionDigits: dp, maximumFractionDigits: dp });
}

function nice(d?: string | null) {
  if (!d) return "";
  return new Date(d + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
}

function Mark() {
  // An envelope and a bank card overlapping; the tick lives where they agree.
  return (
    <svg width="34" height="26" viewBox="0 0 34 26" aria-hidden>
      <rect x="1" y="1" width="20" height="15" rx="2.5" fill="none" stroke="currentColor" strokeWidth="1.8" />
      <path d="M1.8 2.5 11 9.5l9.2-7" fill="none" stroke="currentColor" strokeWidth="1.8" />
      <rect x="12" y="9" width="21" height="15" rx="2.5" fill="var(--ink)" />
      <rect x="12" y="12.5" width="21" height="2.4" fill="var(--paper)" opacity=".35" />
      <path d="m15.5 18.6 2.6 2.6 5-5.4" fill="none" stroke="var(--paper)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

const STEPS = ["Read inbox", "AI extracts", "Pull card", "FX convert", "Reconcile"];

export default function Home() {
  const [svc, setSvc] = useState<Svc | null>(null);
  const [inbox, setInbox] = useState<"demo" | "gmail">("demo");
  const [bank, setBank] = useState<"demo" | "plaid">("demo");
  const [data, setData] = useState<PipelineResult | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [step, setStep] = useState(0);
  const [open, setOpen] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Draft[] | null>(null);
  const [drafting, setDrafting] = useState(false);
  const timer = useRef<ReturnType<typeof setInterval>>();

  useEffect(() => {
    fetch("/api/status").then((r) => r.json()).then(setSvc).catch(() => {});
    const p = new URLSearchParams(location.search);
    if (p.get("inbox") === "gmail") setInbox("gmail");
    const e = p.get("error");
    if (e) setErr(e === "gmail_not_configured" ? "Gmail is not configured on this deployment." : "Gmail connection was cancelled or failed.");
    if (p.toString()) history.replaceState(null, "", "/");
  }, []);

  const run = useCallback(async () => {
    setLoading(true);
    setErr(null);
    setStep(0);
    clearInterval(timer.current);
    timer.current = setInterval(() => setStep((s) => Math.min(s + 1, STEPS.length - 1)), 650);
    try {
      const r = await fetch("/api/reconcile", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ inbox, bank }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || "Something went wrong");
      setData(j);
      setStep(STEPS.length);
    } catch (e) {
      setErr(String((e as Error).message));
    } finally {
      clearInterval(timer.current);
      setLoading(false);
    }
  }, [inbox, bank]);

  useEffect(() => {
    run();
  }, [run]);

  async function draft(items: Reconciled[]) {
    setDrafting(true);
    setDrafts(items.map((i) => ({ id: i.id, to: "", subject: i.name, body: "", by: "" })));
    try {
      const r = await fetch("/api/draft", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ items }) });
      const j = await r.json();
      setDrafts(j.drafts);
    } catch {
      setDrafts(null);
      setErr("Could not draft emails.");
    } finally {
      setDrafting(false);
    }
  }

  const emailsById = new Map((data?.emails || []).map((e) => [e.email.id, e]));
  const flagged = (data?.items || []).filter((i) => ACTIONABLE.includes(i.status) && i.status !== "missed_payment");
  const skipped = (data?.emails || []).filter((e) => e.data.kind === "not_subscription");

  return (
    <main className="wrap">
      <header className="top">
        <div className="mark">
          <Mark /> subEX
        </div>
        <span className="model">{svc?.gemini ? `AI: ${svc.gemini}` : "AI: rules fallback (no key)"}</span>
      </header>

      <section className="sources">
        <div className="src">
          <div className="src-label">Inbox</div>
          <div className="seg">
            <button className={inbox === "demo" ? "on" : ""} onClick={() => setInbox("demo")}>Demo inbox</button>
            <button
              className={inbox === "gmail" ? "on" : ""}
              disabled={!svc?.google}
              onClick={() => (svc?.gmailConnected ? setInbox("gmail") : (location.href = "/api/auth/google"))}
            >
              Gmail
            </button>
          </div>
          <div className="src-note">
            {inbox === "gmail" ? (
              <>Read-only, last 6 months.{" "}
                <button onClick={async () => { await fetch("/api/auth/logout", { method: "POST" }); setSvc((s) => s && { ...s, gmailConnected: false }); setInbox("demo"); }}>Disconnect</button>
              </>
            ) : svc && !svc.google ? "Gmail not configured here" : "12 sample emails"}
          </div>
        </div>
        <div className="src">
          <div className="src-label">Bank</div>
          <div className="seg">
            <button className={bank === "demo" ? "on" : ""} onClick={() => setBank("demo")}>Naira card</button>
            <button className={bank === "plaid" ? "on" : ""} disabled={!svc?.plaid} onClick={() => setBank("plaid")}>Plaid</button>
          </div>
          <div className="src-note">{bank === "plaid" ? "Plaid sandbox test bank" : "Synthetic statement at today's rate"}</div>
        </div>
      </section>

      {(loading || !data) && (
        <div className="pipe" aria-live="polite">
          {STEPS.map((s, i) => (
            <span key={s} className={"step " + (i < step ? "done" : i === step && loading ? "live" : "")}>{s}</span>
          ))}
        </div>
      )}

      {err && <div className="warn err">{err}</div>}

      {data && (
        <>
          <section className="hero">
            <div className="kicker">You are spending</div>
            <div className="big">
              {money(data.totals.monthlyNgn)}<em>/mo</em>
            </div>
            <div className="hero-sub">
              about {money(data.totals.monthlyUsd, "USD")} across {data.totals.active} subscriptions.{" "}
              {data.totals.leakNgn > 0 && (
                <>
                  <span className="leak">{money(data.totals.leakNgn)}/mo is leaking</span> through {data.totals.flagged} problems.
                </>
              )}
            </div>
            <div className="fxline">
              1 USD = ₦{data.meta.fx.ngnPerUsd.toFixed(2)} · {data.meta.fx.source} · FX spread allowance {(data.meta.tolerance * 100).toFixed(0)}% · extractor: {data.meta.extractor}
            </div>
          </section>

          {data.meta.warnings.map((w) => (
            <div key={w} className="warn">{w}</div>
          ))}

          <div className="actions">
            <button className="btn" disabled={!flagged.length || drafting} onClick={() => draft(flagged)}>
              {drafting ? "Drafting…" : `Draft fixes for all ${flagged.length} flagged`}
            </button>
            <button className="btn ghost" disabled={loading} onClick={run}>{loading ? "Checking…" : "Run again"}</button>
          </div>

          <div className="ledger-head">
            <h2>The ledger</h2>
            <span>inbox says vs bank says</span>
          </div>

          {data.items.map((it, idx) => (
            <Row
              key={it.id}
              it={it}
              idx={idx}
              open={open === it.id}
              toggle={() => setOpen(open === it.id ? null : it.id)}
              emails={it.emailIds.map((id) => emailsById.get(id)!).filter(Boolean)}
              stream={data.streams.find((s) => s.id === it.streamId)}
              onDraft={() => draft([it])}
            />
          ))}

          {skipped.length > 0 && (
            <details className="skipped">
              <summary>{skipped.length} emails the AI decided were not subscriptions</summary>
              <ul>
                {skipped.map((e) => (
                  <li key={e.email.id}>
                    <b>{e.email.subject}</b> <span style={{ color: "var(--ink-3)" }}>({e.data.vendor || e.email.from})</span>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </>
      )}

      <footer className="foot">
        <span>Built by Favour Ndukwu for AI OpenBuild. Demo data is synthetic; seeded scenarios are labelled.</span>
        <a href="/testing">How we tested it →</a>
      </footer>

      {drafts && (
        <>
          <div className="scrim" onClick={() => !drafting && setDrafts(null)} />
          <aside className="sheet" role="dialog" aria-label="Drafted emails">
            <div className="sheet-head">
              <h3>Drafted fixes</h3>
              <button className="x" aria-label="Close" onClick={() => setDrafts(null)}>✕</button>
            </div>
            {drafts.map((d) => (
              <div className="draft" key={d.id}>
                {drafting ? (
                  <>
                    <div className="draft-subj">{d.subject}</div>
                    <div className="draft-body typing">Writing</div>
                  </>
                ) : (
                  <>
                    <div className="draft-to">To: {d.to}</div>
                    <div className="draft-subj">{d.subject}</div>
                    <div className="draft-body">{d.body}</div>
                    <div className="row-btns">
                      <button className="small-btn solid" onClick={() => navigator.clipboard?.writeText(`${d.subject}\n\n${d.body}`)}>Copy</button>
                      {d.to !== "You" && (
                        <a className="small-btn" href={`mailto:?subject=${encodeURIComponent(d.subject)}&body=${encodeURIComponent(d.body)}`}>Open in mail</a>
                      )}
                      <span className="by" style={{ alignSelf: "center" }}>{d.by === "gemini" ? "written by Gemini" : "template (no AI key)"}</span>
                    </div>
                  </>
                )}
              </div>
            ))}
            <p className="by">Nothing is sent. You review and send it yourself.</p>
          </aside>
        </>
      )}
    </main>
  );
}

function Row({
  it, idx, open, toggle, emails, stream, onDraft,
}: {
  it: Reconciled;
  idx: number;
  open: boolean;
  toggle: () => void;
  emails: ExtractedEmail[];
  stream?: PipelineResult["streams"][number] & { note?: string };
  onDraft: () => void;
}) {
  const gap = it.gapPct;
  const sub =
    it.status === "ghost_charge" ? "On your card, nowhere in your inbox"
    : it.status === "receipt_only" ? "In your inbox, not on this card"
    : it.expected ? `${it.expected.cycle}${it.nextDate ? " · next " + nice(it.nextDate) : ""}` : "";
  return (
    <article className="row" style={{ animationDelay: `${idx * 50}ms` }}>
      <button className="row-top" onClick={toggle} aria-expanded={open}>
        <div className="row-name">
          {it.name}
          <small>{sub}</small>
        </div>
        <span className={"stamp s-" + it.status}>{LABEL[it.status]}</span>
      </button>
      <div className="vs" onClick={toggle}>
        <div className={"side" + (it.expected ? "" : " empty")}>
          <div className="lbl">Inbox says</div>
          <div className="amt">{it.expected ? money(it.expected.amount, it.expected.currency) : "nothing"}</div>
          <div className="meta">{emails.length ? `${emails.length} email${emails.length > 1 ? "s" : ""}` : "no emails"}</div>
        </div>
        <div className={"gap " + (gap != null ? (gap > 0.06 ? "up" : "ok") : "")}>
          {gap != null ? `${gap >= 0 ? "+" : ""}${(gap * 100).toFixed(1)}%` : "vs"}
        </div>
        <div className={"side" + (it.charged ? "" : " empty")}>
          <div className="lbl">Bank says</div>
          <div className="amt">{it.charged ? money(it.charged.amount, it.charged.currency) : "nothing"}</div>
          <div className="meta">
            {it.charged ? nice(it.charged.date) : "no charge"}
            {it.chargedInExpectedCcy != null && it.expected && it.charged?.currency !== it.expected.currency ? ` ≈ ${money(it.chargedInExpectedCcy, it.expected.currency)}` : ""}
          </div>
        </div>
      </div>
      {open && (
        <div className="detail">
          <h4>Why the engine says this</h4>
          <ol className="reasons">{it.reasons.map((r) => <li key={r}>{r}</li>)}</ol>

          {emails.length > 0 && <h4>What the AI read</h4>}
          {emails.map((e) => (
            <div className="mail" key={e.email.id}>
              <div className="mail-subj">{e.email.subject}</div>
              <div className="mail-from">{e.email.from} · {e.email.date} · {e.data.kind.replace("_", " ")}</div>
              {e.data.evidence && <div style={{ marginTop: 6 }}>Evidence: <span className="ev">{e.data.evidence}</span></div>}
              <div className="json">{JSON.stringify({ vendor: e.data.vendor, amount: e.data.amount, currency: e.data.currency, cycle: e.data.cycle, charge_date: e.data.charge_date, next_date: e.data.next_date, confidence: e.data.confidence, by: e.extractor }, null, 1)}</div>
            </div>
          ))}

          {stream && (
            <>
              <h4>Card statement · {stream.merchant}</h4>
              <div className="txns">
                {stream.txns.flatMap((t, i) => [
                  <span key={i + "d"}>{t.date}</span>,
                  <span key={i + "a"}>{money(t.amount, stream.currency)}</span>,
                ])}
              </div>
              {stream.note && <div className="by" style={{ marginTop: 6 }}>demo line: {stream.note}</div>}
            </>
          )}

          {ACTIONABLE.includes(it.status) && (
            <div className="row-btns">
              <button className="small-btn solid" onClick={onDraft}>
                {it.status === "price_hike" ? "Draft negotiation" : it.status === "missed_payment" ? "How to fix" : "Draft cancellation"}
              </button>
            </div>
          )}
        </div>
      )}
    </article>
  );
}
