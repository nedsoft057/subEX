"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ExtractedEmail, PipelineResult, Reconciled, Status } from "@/lib/types";
import { Logo, Wordmark } from "../components";
import { CaseDrawer, CasesList, loadCases, saveCases, stateLabel } from "./agent-ui";
import { defaultKind, factsFrom, type Case } from "@/lib/case";

type Draft = { id: string; to: string; subject: string; body: string; by: string };
type Svc = { gemini: string | null; geminiError?: string | null; google: boolean; gmailConnected: boolean; gmailSend?: boolean; plaid: boolean };
type Decision = "keep" | "cancel";
type Stream = PipelineResult["streams"][number] & { note?: string };

const LABEL: Record<Status, string> = {
  matched: "All good",
  price_hike: "Price went up",
  trial_converted: "Trial ended",
  ghost_charge: "No receipt",
  missed_payment: "Payment failed",
  receipt_only: "Other card",
};
const TONE: Record<Status, string> = {
  matched: "green",
  price_hike: "red",
  trial_converted: "violet",
  ghost_charge: "amber",
  missed_payment: "blue",
  receipt_only: "grey",
};
const ACTIONABLE: Status[] = ["price_hike", "trial_converted", "ghost_charge", "missed_payment"];
// Only these are worth an email to the company: money you can win back or stop.
const EMAILABLE: Status[] = ["price_hike", "trial_converted", "ghost_charge"];

// App store billing is managed in the store, not by emailing the app maker.
function storeFor(name: string) {
  if (/google play/i.test(name)) return { name: "Google Play", manage: "https://play.google.com/store/account/subscriptions", refund: "https://support.google.com/googleplay/workflow/9813244" };
  if (/\bapple\b|app store|itunes/i.test(name)) return { name: "the App Store", manage: "https://apps.apple.com/account/subscriptions", refund: "https://reportaproblem.apple.com" };
  return null;
}

// One plain sentence per subscription: what is going on, in words a person uses.
function story(it: Reconciled, hasBank: boolean, hasInbox: boolean): string {
  const exp = it.expected ? money(it.expected.amount, it.expected.currency) : null;
  const via = it.name.includes(" via ") ? it.name.split(" via ")[1] : null;
  switch (it.status) {
    case "price_hike":
      if (!exp) return "Charging more than before";
      // say both prices in the same currency
      return `Now ${it.chargedInExpectedCcy != null && it.charged?.currency !== it.expected!.currency ? "about " + money(it.chargedInExpectedCcy, it.expected!.currency) : money(it.charged?.amount, it.charged?.currency)}, up from ${exp}`;
    case "trial_converted":
      return "Free trial ended and it started charging you";
    case "ghost_charge":
      if (/google play|apple/i.test(it.name)) return hasInbox ? "Charging monthly through the app store. No receipt says which app" : "Charging monthly through the app store";
      return hasInbox ? "Charging your card every month, but there's no receipt in your inbox" : "Charging your card every month";
    case "missed_payment":
      return it.charged ? `Last payment failed. Last paid ${nice(it.charged.date)}` : "Your last payment failed";
    case "receipt_only":
      return hasBank ? `Receipts in your inbox${exp ? ` for ${exp}` : ""}, but it's paid from another card` : `Found in your inbox${exp ? `, ${exp}` : ""}`;
    default:
      if (it.gapPct != null && it.gapPct < -0.05) return `Paying less than your last receipt (${exp})`;
      return via ? `Billed through ${via}, matches your receipt` : it.nextDate ? `Charged as expected. Next on ${nice(it.nextDate)}` : "Charged as expected";
  }
}

// statement names arrive shouting ("APPLE.COM/BILL", "SHOWMAX NG"); show them like a brand
function pretty(name: string) {
  const n = name.replace(/\.com\/bill\b/i, "").replace(/\s+(ng|ngn|lagos|nigeria)$/i, "").trim();
  return n === n.toUpperCase() && /[A-Z]{3}/.test(n) ? n.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()) : n;
}

function money(n: number | null | undefined, ccy = "NGN") {
  if (n == null) return "";
  const sym = ccy === "NGN" ? "₦" : ccy === "USD" ? "$" : ccy === "GBP" ? "£" : ccy === "EUR" ? "€" : ccy + " ";
  const dp = ccy === "NGN" ? 0 : 2;
  return sym + n.toLocaleString("en-US", { minimumFractionDigits: dp, maximumFractionDigits: dp });
}
const nice = (d?: string | null) =>
  d ? new Date(d + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }) : "";

function useCountUp(target: number, ms = 900) {
  const [v, setV] = useState(0);
  const from = useRef(0);
  useEffect(() => {
    const start = performance.now();
    const a = from.current;
    let raf = 0;
    const tick = (t: number) => {
      const p = Math.min(1, (t - start) / ms);
      const e = 1 - Math.pow(1 - p, 3);
      setV(a + (target - a) * e);
      if (p < 1) raf = requestAnimationFrame(tick);
      else from.current = target;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);
  return v;
}

export default function Dashboard() {
  const [svc, setSvc] = useState<Svc | null>(null);
  // Live = the user's own Gmail and statement. Demo = sample data. Never mixed.
  const [mode, setMode] = useState<"live" | "demo" | null>(null);
  const [csv, setCsv] = useState<{ name: string; text: string } | null>(null); // user's own statement
  const [usePlaid, setUsePlaid] = useState(false);
  const [sampleCsv, setSampleCsv] = useState<string | null>(null); // demo only
  const inbox: "demo" | "gmail" | "none" = mode === "demo" ? "demo" : svc?.gmailConnected ? "gmail" : "none";
  const bank: "demo" | "plaid" | "csv" | "none" = mode === "demo" ? (sampleCsv ? "csv" : "demo") : csv ? "csv" : usePlaid ? "plaid" : "none";
  const csvText = mode === "demo" ? sampleCsv : csv?.text;
  const liveEmpty = mode === "live" && inbox === "none" && bank === "none";
  const [cases, setCases] = useState<Case[]>([]);
  const [openCaseId, setOpenCaseId] = useState<string | null>(null);
  const [showCases, setShowCases] = useState(false);
  const [decisions, setDecisions] = useState<Record<string, Decision>>({});
  const [starting, setStarting] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [data, setData] = useState<PipelineResult | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [reading, setReading] = useState<string | null>(null); // PDF statement progress
  const [loading, setLoading] = useState(false);
  const [sel, setSel] = useState<string | null>(null);
  const [filter, setFilter] = useState<"all" | "flagged" | "ok">("all");
  const [drafts, setDrafts] = useState<Draft[] | null>(null);
  const [drafting, setDrafting] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);

  useEffect(() => {
    setCases(loadCases());
    try {
      setDecisions(JSON.parse(localStorage.getItem("subex.decisions.v1") || "{}"));
      const st = sessionStorage.getItem("subex.csv");
      const v = st ? JSON.parse(st) : null;
      // an older version stored PDFs as raw text; drop that so the PDF gets read properly
      if (v && /^%PDF/.test(v.text || "")) sessionStorage.removeItem("subex.csv");
      else if (v) setCsv(v);
    } catch {
      /* storage unavailable */
    }
  }, []);

  const updateCase = (c: Case) =>
    setCases((all) => {
      const next = all.some((x) => x.id === c.id) ? all.map((x) => (x.id === c.id ? c : x)) : [...all, c];
      saveCases(next);
      return next;
    });
  const decide = (id: string, d: Decision) =>
    setDecisions((all) => {
      const next = { ...all, [id]: d };
      try {
        localStorage.setItem("subex.decisions.v1", JSON.stringify(next));
      } catch {
        /* ignore */
      }
      return next;
    });

  async function loadCsv(name: string, text: string) {
    const v = { name, text };
    setCsv(v);
    try {
      sessionStorage.setItem("subex.csv", JSON.stringify(v));
    } catch {
      /* too big for session storage, keep in memory */
    }
    setMode("live");
  }

  useEffect(() => {
    const wantSample = new URLSearchParams(location.search).get("sample") === "1";
    fetch("/api/status")
      .then((r) => r.json())
      .then((st: Svc) => {
        setSvc(st);
        // real data first: anything connected means live, no switching needed
        let hasCsv = false;
        try {
          hasCsv = !!sessionStorage.getItem("subex.csv");
        } catch {
          /* ignore */
        }
        setMode(wantSample && !st.gmailConnected && !hasCsv ? "demo" : "live");
      })
      .catch(() => setMode("live"));
    const p = new URLSearchParams(location.search);
    const e = p.get("error");
    if (e) setErr(e === "gmail_not_configured" ? "Gmail is not configured on this deployment." : "Gmail connection was cancelled or failed.");
    if (p.toString()) history.replaceState(null, "", "/app");
  }, []);

  const run = useCallback(async () => {
    if (!mode) return;
    if (liveEmpty) {
      setData(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    setErr(null);
    const call = () => fetch("/api/reconcile", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ inbox, bank, csv: bank === "csv" ? csvText : undefined }) });
    try {
      let r: Response;
      try {
        r = await call();
      } catch {
        r = await call(); // mobile networks drop requests when switching towers: one quiet retry
      }
      const raw = await r.text();
      let j;
      try {
        j = JSON.parse(raw);
      } catch {
        throw new Error(r.status === 413 ? "That statement is too big. Try a shorter date range." : "That took longer than usual. Tap Run again and it will pick up where it left off.");
      }
      if (j.error === "GMAIL_AUTH") {
        setSvc((x) => x && { ...x, gmailConnected: false, gmailSend: false });
        throw new Error("GMAIL_AUTH");
      }
      if (!r.ok) throw new Error(j.error || "Something went wrong. Tap Run again.");
      if (j.gmailLost) {
        setSvc((x) => x && { ...x, gmailConnected: false, gmailSend: false });
        setErr("GMAIL_AUTH");
      }
      setData(j);
    } catch (e) {
      const m = String((e as Error).message);
      setErr(/failed to fetch|network|load failed/i.test(m) ? "Your connection dropped. Tap Run again." : m);
    } finally {
      setLoading(false);
    }
  }, [mode, inbox, bank, csvText, liveEmpty]);

  useEffect(() => {
    run();
  }, [run]);

  async function draft(items: Reconciled[]) {
    setDrafting(true);
    setSel(null);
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

  const actionable = (st: Status) => ACTIONABLE.includes(st) && !(st === "ghost_charge" && inbox === "none");
  const lab = (st: Status) => (st === "receipt_only" && bank === "none" ? "Inbox only" : st === "ghost_charge" && inbox === "none" ? "Recurring" : LABEL[st]);
  const items = data?.items || [];
  const emailsById = useMemo(() => new Map((data?.emails || []).map((e) => [e.email.id, e])), [data]);
  const flagged = items.filter((i) => actionable(i.status));
  const emailable = items.filter((i) => EMAILABLE.includes(i.status) && !storeFor(i.name) && !(i.status === "ghost_charge" && inbox === "none"));
  const fixes = flagged.filter((i) => !emailable.includes(i));
  const shown = items.filter((i) => (filter === "all" ? true : filter === "flagged" ? actionable(i.status) : i.status === "matched"));
  const selected = items.find((i) => i.id === sel) || null;

  const total = useCountUp(data?.totals.monthlyNgn || 0);
  const leak = useCountUp(data?.totals.leakNgn || 0);

  const byStatus = (Object.keys(LABEL) as Status[])
    .map((s) => ({ s, v: items.filter((i) => i.status === s).reduce((a, i) => a + i.monthlyNgn, 0) }))
    .filter((x) => x.v > 0);
  const sum = byStatus.reduce((a, x) => a + x.v, 0) || 1;

  const disconnectGmail = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    setSvc((x) => x && { ...x, gmailConnected: false, gmailSend: false });
  };

  const sources = (
    <div className="db-sources">
      {mode === "live" && (
        <span className="live-pill small">
          <i className="live-dot" /> Live
        </span>
      )}
      <input
        ref={fileRef}
        type="file"
        accept=".csv,text/csv,.pdf,application/pdf"
        hidden
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (!f) return;
          const head = new Uint8Array(await f.slice(0, 5).arrayBuffer());
          const isPdf = /\.pdf$/i.test(f.name) || f.type === "application/pdf" || String.fromCharCode(...head) === "%PDF-";
          if (f.size > 25 * 1024 * 1024) return setErr("That file is over 25 MB. Download a shorter date range from your bank app.");
          if (!isPdf) {
            // read and trim it here: a 10 MB export becomes a few hundred KB of money-out rows
            try {
              const { slimCsv } = await import("@/lib/parse-statement");
              const { csv: text } = slimCsv(await f.text());
              return loadCsv(f.name, text);
            } catch (x) {
              return setErr((x as Error).message || "Could not read that file.");
            }
          }
          // PDFs are read here in the browser, so a 100 page statement never gets uploaded
          setErr(null);
          setReading("Reading your statement…");
          try {
            const { pdfFileToCsv } = await import("@/lib/pdf-statement");
            const { csv: text, rows } = await pdfFileToCsv(f, (d, t) => setReading(`Reading page ${d} of ${t}…`));
            setReading(`Found ${rows.toLocaleString()} transactions`);
            await loadCsv(f.name, text);
          } catch (x) {
            setErr((x as Error).message || "Could not read that PDF.");
          } finally {
            setTimeout(() => setReading(null), 1500);
          }
        }}
      />
      {mode === "demo" ? (
        <div className="src-note2">
          <b>Sample data</b>
          A sample inbox and naira card, for trying subEX without connecting anything.
          <button className="mini-btn2" onClick={() => setMode("live")}>
            Use my own data
          </button>
          <button
            className="linkish"
            onClick={async () => {
              if (sampleCsv) return setSampleCsv(null);
              setSampleCsv(await (await fetch("/samples/naira-card-statement.csv")).text());
            }}
          >
            {sampleCsv ? "Use the sample card instead" : "Use the sample bank statement"}
          </button>
        </div>
      ) : (
        <>
          <div className="src-item">
            <img src="/logos/gmail.svg" alt="" width={16} height={16} />
            <span className="src-name">Gmail</span>
            {svc?.gmailConnected ? (
              <>
                <em className="ok-tag">Connected</em>
                <button className="linkish" onClick={disconnectGmail}>Disconnect</button>
              </>
            ) : svc?.google ? (
              <button className="mini-btn2" onClick={() => (location.href = "/api/auth/google")}>Connect</button>
            ) : (
              <em className="off-tag">Not set up</em>
            )}
          </div>
          <div className="src-item">
            <span className="bank-ic">₦</span>
            <span className="src-name">Statement</span>
            {csv ? (
              <>
                <em className="ok-tag" title={csv.name}>Added</em>
                <button className="linkish" onClick={() => fileRef.current?.click()}>Replace</button>
              </>
            ) : (
              <button className="mini-btn2" onClick={() => fileRef.current?.click()}>{reading ? "Reading…" : "Upload"}</button>
            )}
          </div>
          {svc?.plaid && !csv && (
            <label className="src-item plaid-row">
              <input type="checkbox" checked={usePlaid} onChange={(e) => setUsePlaid(e.target.checked)} />
              <span className="src-name">Plaid sandbox</span>
              <em className="off-tag">test bank</em>
            </label>
          )}
          {csv && <small className="csv-name2">{csv.name}</small>}
        </>
      )}
    </div>
  );

  return (
    <div className="db">
      <aside className="db-side">
        <Link href="/" className="side-brand">
          <Wordmark />
        </Link>
        <nav className="side-nav">
          <a className="on">
            <i className="ic ic-ledger" /> Overview
          </a>
          <button onClick={() => emailable.length && draft(emailable)} disabled={!emailable.length}>
            <i className="ic ic-draft" /> Drafts <span className="count">{emailable.length || ""}</span>
          </button>
          <button onClick={() => setShowCases(true)}>
            <i className="ic ic-agent" /> Agent <span className="count agent">{cases.filter((c) => c.state !== "closed" && c.state !== "resolved").length || ""}</span>
          </button>
          <Link href="/testing">
            <i className="ic ic-test" /> Testing
          </Link>
          <Link href="/">
            <i className="ic ic-home" /> Home
          </Link>
        </nav>
        <div className="side-block">
          <div className="side-label">Sources</div>
          {sources}
        </div>
        <div className="side-foot">
          {data && (
            <small>
              1 USD = ₦{data.meta.fx.ngnPerUsd.toFixed(2)}
              <br />
              {data.meta.fx.source.split(" ")[0]}
            </small>
          )}
        </div>
      </aside>

      <main className="db-main">
        <header className="db-top">
          <div className="mob-brand">
            <Link href="/">
              <Wordmark />
            </Link>
          </div>
          <div className="db-title">
            <h1>Your subscriptions</h1>
            <span>
              {mode === "demo"
                ? "Sample data"
                : liveEmpty
                  ? "Connect your accounts to start"
                  : `Live · ${[inbox === "gmail" ? "your Gmail" : null, bank === "csv" ? "your bank statement" : bank === "plaid" ? "Plaid sandbox (test bank)" : null].filter(Boolean).join(" + ")}`}
            </span>
          </div>
          <button className="btn-ghost" disabled={loading} onClick={run}>
            <span className={"refresh" + (loading ? " spin" : "")}>↻</span> {loading ? "Checking" : "Refresh"}
          </button>
        </header>

        <div className="mob-sources">{sources}</div>

        {loading && !data && !liveEmpty && (
          <section className="skel" aria-live="polite" aria-label="Checking your subscriptions">
            <div className="skel-hero" />
            {[0, 1, 2, 3].map((n) => (
              <div key={n} className="skel-row" style={{ animationDelay: `${n * 120}ms` }} />
            ))}
          </section>
        )}

        {liveEmpty && (
          <section className="onboard">
            <span className="live-pill"><i className="live-dot" /> Live</span>
            <h2>Audit your real subscriptions</h2>
            <p>Connect Gmail for receipts, and add a bank statement for what actually left your account. Nothing is ever sent without you.</p>
            <div className="ob-grid">
              <div className="ob-card">
                <img src="/logos/gmail.svg" alt="" width={26} height={26} />
                <b>Gmail</b>
                <small>Receipts, price changes, trials and failed payments as evidence.</small>
                {svc?.google ? (
                  <button className="btn-dark2" onClick={() => (location.href = "/api/auth/google")}>Connect Gmail</button>
                ) : (
                  <small className="off-tag">Not set up on this deployment</small>
                )}
              </div>
              <div className="ob-card">
                <span className="bank-ic big">₦</span>
                <b>Bank statement</b>
                <small>Download your statement from your bank app as a PDF or CSV. A full year works best.</small>
                <button className="btn-dark2" onClick={() => fileRef.current?.click()}>{reading || "Upload statement"}</button>
              </div>
            </div>
            <button className="linkish" onClick={() => setMode("demo")}>No accounts handy? Try it with sample data</button>
          </section>
        )}
        {mode === "live" && inbox === "gmail" && bank === "none" && (
          <div className="note action">
            <span>Showing your Gmail only. Add a bank statement so subEX can check what was actually charged.</span>
            <button className="btn-dark2" onClick={() => fileRef.current?.click()}>{reading || "Upload statement"}</button>
          </div>
        )}
        {mode === "live" && inbox === "none" && bank !== "none" && svc?.google && (
          <div className="note action soft">
            <span>Connect Gmail to add receipts and price emails as evidence.</span>
            <button className="btn-ghost" onClick={() => (location.href = "/api/auth/google")}>Connect Gmail</button>
          </div>
        )}
        {err === "GMAIL_AUTH" ? (
          <div className="note action soft">
            <span>Gmail disconnected. Reconnect it to bring your receipts back in.</span>
            <button className="btn-dark2" onClick={() => (location.href = "/api/auth/google")}>Reconnect</button>
          </div>
        ) : err ? (
          <div className="note err">{err}</div>
        ) : null}

        {data && (
          <>
            <section className="hero-card">
              <div className="hc-left">
                <small>Your monthly commitment</small>
                <div className="hc-big">
                  {money(total)}
                  <em>/mo</em>
                </div>
                <div className="hc-sub">
                  ≈ {money(data.totals.monthlyUsd, "USD")} · {data.totals.active} active
                  {data.totals.leakNgn > 0 && <span className="leak-pill">{money(leak)}/mo you could save</span>}
                </div>
                <div className="compo" aria-label="Monthly spend by verdict">
                  {byStatus.map((x, n) => (
                    <span key={x.s} className={"seg t-" + TONE[x.s]} style={{ width: `${(x.v / sum) * 100}%`, animationDelay: `${n * 80}ms` }} title={`${lab(x.s)} ${money(x.v)}`} />
                  ))}
                </div>
                <div className="legend">
                  {byStatus.map((x) => (
                    <span key={x.s}>
                      <i className={"t-" + TONE[x.s]} />
                      {lab(x.s)} {money(x.v)}
                    </span>
                  ))}
                </div>
              </div>
              <div className="hc-right">
                <div className="hc-action">
                  {emailable.length ? (
                    <>
                      <b>{emailable.length} worth writing to the company about</b>
                      <p>Price increases, charges with no receipt and trials that turned paid. subEX writes the email with your exact numbers; you review and send.</p>
                      <button className="btn-white" disabled={drafting} onClick={() => draft(emailable)}>
                        {drafting ? "Writing…" : `Write ${emailable.length === 1 ? "the email" : `${emailable.length} emails`}`}
                      </button>
                    </>
                  ) : fixes.length ? (
                    <>
                      <b>{fixes.length} need a quick fix, no emails needed</b>
                      <p>Failed payments and app store charges are sorted in the app or store itself. Open one to see where.</p>
                      <button className="btn-white" onClick={() => setFilter("flagged")}>Show me</button>
                    </>
                  ) : (
                    <>
                      <b>Nothing needs you right now</b>
                      <p>Every subscription matches what you expected to pay.</p>
                    </>
                  )}
                </div>
              </div>
            </section>

            <section className="kpis">
              <div className="kpi">
                <small>{bank === "none" ? "Found" : "Active"}</small>
                <b>{bank === "none" ? items.length : data.totals.active}</b>
                <span>{bank === "none" ? "subscriptions in your inbox" : "subscriptions charging"}</span>
              </div>
              <div className="kpi">
                <small>Needs attention</small>
                <b className="red">{flagged.length}</b>
                <span>subscriptions to look at</span>
              </div>
              <div className="kpi">
                <small>You could save</small>
                <b className="red">{money(data.totals.leakNgn)}</b>
                <span>a month if you act on these</span>
              </div>
              <div className="kpi">
                <small>Paid elsewhere</small>
                <b>{items.filter((i) => i.status === "receipt_only").length}</b>
                <span>{bank === "none" ? "add a statement to check" : "receipts with no charge on this card"}</span>
              </div>
            </section>

            {(() => {
              const today = new Date().toISOString().slice(0, 10);
              const up = items
                .filter((i) => i.nextDate && i.nextDate >= today && i.monthlyNgn > 0 && i.status !== "missed_payment")
                .sort((a, b) => a.nextDate!.localeCompare(b.nextDate!))
                .slice(0, 4);
              return up.length ? (
                <section className="upcoming">
                  <div className="up-head">
                    <h2>Coming up</h2>
                    <span>next renewals on your card</span>
                  </div>
                  <div className="up-row">
                    {up.map((i) => (
                      <button key={i.id} className="up-card" onClick={() => setSel(i.id)}>
                        <Logo name={i.name} alt={data.streams.find((s) => s.id === i.streamId)?.merchant} domain={i.domain} size={30} />
                        <span>
                          <b>{pretty(i.name)}</b>
                          <small>{nice(i.nextDate)}</small>
                        </span>
                        <span className="up-amt">{i.charged ? money(i.charged.amount, i.charged.currency) : i.expected ? money(i.expected.amount, i.expected.currency) : ""}</span>
                        <span className={"up-dot t-" + TONE[i.status]} />
                      </button>
                    ))}
                  </div>
                </section>
              ) : null;
            })()}

            <section className="subs">
              <div className="subs-top">
                <h2>{filter === "flagged" ? "Needs your attention" : filter === "ok" ? "All good" : "Everything we found"}</h2>
                <div className="chips">
                  {(["all", "flagged", "ok"] as const).map((f) => (
                    <button key={f} className={filter === f ? "on" : ""} onClick={() => setFilter(f)}>
                      {f === "all" ? `All ${items.length}` : f === "flagged" ? `Attention ${items.filter((i) => actionable(i.status)).length}` : `Good ${items.filter((i) => i.status === "matched").length}`}
                    </button>
                  ))}
                </div>
              </div>
              {shown.map((it, idx) => {
                const amt = it.charged ? money(it.charged.amount, it.charged.currency) : it.expected ? money(it.expected.amount, it.expected.currency) : "";
                const cs = cases.find((c) => c.itemId === it.id && c.state !== "closed");
                return (
                  <button key={it.id} className={"sub-row" + (sel === it.id ? " sel" : "")} style={{ animationDelay: `${idx * 40}ms` }} onClick={() => setSel(it.id)}>
                    <Logo name={it.name} alt={data.streams.find((s) => s.id === it.streamId)?.merchant} domain={it.domain} size={40} />
                    <span className="sub-mid">
                      <b>{pretty(it.name)}</b>
                      <small>{story(it, bank !== "none", inbox !== "none")}</small>
                    </span>
                    <span className="sub-end">
                      <b>{amt}{amt && <em>{(it.expected?.cycle || "monthly") === "yearly" ? "/yr" : "/mo"}</em>}</b>
                      <span className={"pill t-" + TONE[it.status]}>
                        <i />
                        {cs ? stateLabel(cs) : lab(it.status)}
                      </span>
                    </span>
                  </button>
                );
              })}
              {!shown.length && <p className="subs-empty">Nothing here.</p>}
              {!!data.meta.stopped?.length && filter === "all" && <p className="subs-foot">Stopped before your statement ended: {data.meta.stopped.join(", ")}</p>}
            </section>

            <footer className="db-foot">
              <span>Built by Favour Ndukwu.{mode === "demo" ? " Sample data is synthetic and labelled in each detail view." : " Your data stays in your browser session; nothing is sent without your approval."}</span>
              <Link href="/testing">How it is tested →</Link>
            </footer>
          </>
        )}
      </main>

      {selected && data && (
        <Drawer
          it={selected}
          emails={selected.emailIds.map((id) => emailsById.get(id)!).filter(Boolean)}
          stream={data.streams.find((s) => s.id === selected.streamId) as Stream | undefined}
          onClose={() => setSel(null)}
          onDraft={() => draft([selected])}
          decision={decisions[selected.id]}
          onDecide={(d) => decide(selected.id, d)}
          existing={cases.find((c) => c.itemId === selected.id && c.state !== "closed")}
          starting={starting === selected.id}
          onOpenCase={(id) => {
            setSel(null);
            setOpenCaseId(id);
          }}
          onStart={async () => {
            const it = selected;
            const stream = data.streams.find((s) => s.id === it.streamId);
            const emails = it.emailIds.map((id) => emailsById.get(id)!).filter(Boolean);
            const d = decisions[it.id];
            const kind = d === "cancel" ? "cancel" : defaultKind(it.status, d === "keep" ? true : d === "cancel" ? false : undefined);
            const facts = factsFrom(it, stream, emails);
            setStarting(it.id);
            try {
              const r = await fetch("/api/agent", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "open", facts, kind }) });
              const j = (await r.json()) as { subject: string; body: string; by: "gemini" | "rules"; error?: string };
              if (!r.ok) throw new Error(j.error);
              const id = Math.random().toString(36).slice(2, 10);
              const t = new Date().toISOString();
              updateCase({ id, itemId: it.id, vendor: it.name, kind, facts, to: "", messages: [{ id: id + "m", role: "agent", subject: j.subject, body: j.body, at: t, status: "draft", by: j.by }], state: "drafting", createdAt: t });
              setSel(null);
              setOpenCaseId(id);
            } catch (e) {
              setErr(String((e as Error).message));
            } finally {
              setStarting(null);
            }
          }}
        />
      )}

      {showCases && (
        <CasesList
          cases={cases}
          onClose={() => setShowCases(false)}
          onOpen={(id) => {
            setShowCases(false);
            setOpenCaseId(id);
          }}
        />
      )}

      {openCaseId && cases.find((c) => c.id === openCaseId) && (
        <CaseDrawer c={cases.find((c) => c.id === openCaseId)!} gmailSend={!!svc?.gmailSend} onChange={updateCase} onClose={() => setOpenCaseId(null)} />
      )}

      {drafts && (
        <>
          <div className="scrim2" onClick={() => !drafting && setDrafts(null)} />
          <aside className="drawer" role="dialog" aria-label="Drafted emails">
            <div className="dr-head">
              <div>
                <small>Drafts</small>
                <h3>{drafting ? "Preparing your emails" : `${drafts.length} ready for review`}</h3>
              </div>
              <button className="x2" aria-label="Close" onClick={() => setDrafts(null)}>
                ✕
              </button>
            </div>
            {drafts.map((d) => (
              <div className="draft2" key={d.id}>
                {drafting ? (
                  <>
                    <div className="sk w60" />
                    <div className="sk" />
                    <div className="sk" />
                    <div className="sk w80" />
                  </>
                ) : (
                  <>
                    <span className="dr-to">
                      <Logo name={d.subject + " " + d.to} size={22} />
                      <small>To: {d.to}</small>
                    </span>
                    <b>{d.subject}</b>
                    <p>{d.body}</p>
                    <div className="dr-btns">
                      <button
                        className="btn-dark2"
                        onClick={() => {
                          navigator.clipboard?.writeText(`${d.subject}\n\n${d.body}`);
                          setCopied(d.id);
                          setTimeout(() => setCopied(null), 1400);
                        }}
                      >
                        {copied === d.id ? "Copied" : "Copy"}
                      </button>
                      {d.to !== "You" && (
                        <a className="btn-ghost" href={`mailto:?subject=${encodeURIComponent(d.subject)}&body=${encodeURIComponent(d.body)}`}>
                          Open in mail
                        </a>
                      )}
                      <span className="by2">{d.by === "gemini" ? "Written by Gemini" : "Template, no AI key"}</span>
                    </div>
                  </>
                )}
              </div>
            ))}
            <small className="by2">Nothing is sent. You review and send it yourself.</small>
          </aside>
        </>
      )}
    </div>
  );
}

function Drawer({
  it,
  emails,
  stream,
  onClose,
  onDraft,
  decision,
  onDecide,
  existing,
  starting,
  onStart,
  onOpenCase,
}: {
  it: Reconciled;
  emails: ExtractedEmail[];
  stream?: Stream;
  onClose: () => void;
  onDraft: () => void;
  decision?: Decision;
  onDecide: (d: Decision) => void;
  existing?: Case;
  starting: boolean;
  onStart: () => void;
  onOpenCase: (id: string) => void;
}) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  const max = Math.max(...(stream?.txns.map((t) => t.amount) || [1]));
  const min = Math.min(...(stream?.txns.map((t) => t.amount) || [0]));
  return (
    <>
      <div className="scrim2" onClick={onClose} />
      <aside className="drawer" role="dialog" aria-label={it.name}>
        <div className="dr-head">
          <div>
            <span className={"pill t-" + TONE[it.status]}>
              <i />
              {LABEL[it.status]}
            </span>
            <h3 className="dr-title">
              <Logo name={it.name} alt={stream?.merchant} domain={it.domain} size={34} />
              {it.name}
            </h3>
          </div>
          <button className="x2" aria-label="Close" onClick={onClose}>
            ✕
          </button>
        </div>

        <div className="dr-vs">
          <div>
            <small>Expected</small>
            <b>{it.expected ? money(it.expected.amount, it.expected.currency) : "nothing"}</b>
          </div>
          <div className={"dr-gap" + (it.gapPct != null && it.gapPct > 0.06 ? " up" : "")}>{it.gapPct != null ? `${it.gapPct >= 0 ? "+" : ""}${(it.gapPct * 100).toFixed(1)}%` : "vs"}</div>
          <div>
            <small>Actually charged</small>
            <b>{it.charged ? money(it.charged.amount, it.charged.currency) : "nothing"}</b>
          </div>
        </div>

        <h4>Here&apos;s what we found</h4>
        <ol className="why">
          {it.reasons.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ol>

        {emails.length > 0 && <h4>Email evidence</h4>}
        {emails.map((e) => (
          <div className="read" key={e.email.id}>
            <div className="read-top">
              <b>{e.email.subject}</b>
              <span className="kind">{e.data.kind.replace("_", " ")}</span>
            </div>
            <small>
              {e.email.from} · {e.email.date}
            </small>
            {e.data.evidence && (
              <div className="evid">
                Evidence <mark>{e.data.evidence}</mark>
              </div>
            )}
            <div className="kv">
              {(
                [
                  ["vendor", e.data.vendor],
                  ["amount", e.data.amount != null ? `${e.data.amount} ${e.data.currency || ""}` : null],
                  ["cycle", e.data.cycle],
                  ["charged", e.data.charge_date],
                  ["next", e.data.next_date],
                  ["confidence", e.data.confidence.toFixed(2)],
                ] as [string, string | null][]
              ).map(([k, v]) => (
                <span key={k}>
                  <small>{k}</small>
                  {v ?? "null"}
                </span>
              ))}
            </div>
            <small className="by2">{e.extractor === "gemini" ? "Extracted by Gemini" : "Extracted by rules fallback"}</small>
          </div>
        ))}

        {stream && (
          <>
            <h4>Actual card activity · {stream.merchant}</h4>
            <div className="spark-bars">
              {stream.txns.map((t, n) => (
                <div key={n} className="sb">
                  <span className="sb-track">
                    <span className="sb-bar" style={{ height: `${Math.max(8, ((t.amount - min * 0.6) / (max - min * 0.6)) * 100)}%`, animationDelay: `${n * 70}ms` }} />
                  </span>
                  <small>{nice(t.date)}</small>
                  <b>{money(t.amount, stream.currency)}</b>
                </div>
              ))}
            </div>
            {stream.note && <small className="by2">Demo line: {stream.note}</small>}
          </>
        )}

        {(() => {
          const st = storeFor(it.name);
          if (it.status === "missed_payment")
            return (
              <div className="agent-box">
                <h4>Fix it, or let it end</h4>
                <p className="agent-plan">No email needed. If you still use {it.name}, update your card{st ? ` in ${st.name}` : " in its billing settings"}. If you meant to stop, do nothing and it ends on its own.</p>
                <div className="fix-row">
                  {st ? (
                    <a className="btn-dark2" href={st.manage} target="_blank" rel="noreferrer">Fix payment</a>
                  ) : it.domain ? (
                    <a className="btn-dark2" href={`https://${it.domain}`} target="_blank" rel="noreferrer">Open {it.domain}</a>
                  ) : null}
                  <button className={"btn-ghost" + (decision === "cancel" ? " on" : "")} onClick={() => onDecide("cancel")}>
                    {decision === "cancel" ? "Marked as ending" : "Let it end"}
                  </button>
                </div>
              </div>
            );
          if (st && it.status !== "matched" && it.status !== "receipt_only")
            return (
              <div className="agent-box">
                <h4>Handled in {st.name}</h4>
                <p className="agent-plan">{st.name} bills this, so cancelling and refunds happen there, not by emailing the app. Cancel from your subscriptions list; if you never meant to pay, ask {st.name} for a refund.</p>
                <div className="fix-row">
                  <a className="btn-dark2" href={st.manage} target="_blank" rel="noreferrer">Manage subscription</a>
                  <a className="btn-ghost" href={st.refund} target="_blank" rel="noreferrer">Request a refund</a>
                </div>
              </div>
            );
          return null;
        })()}
        {(it.charged || it.status === "receipt_only") && it.status !== "missed_payment" && !(storeFor(it.name) && it.status !== "matched" && it.status !== "receipt_only") && (
          <div className="agent-box">
            <h4>Hand it to the agent</h4>
            {existing ? (
              <button className="btn-dark2 wide" onClick={() => onOpenCase(existing.id)}>
                Open the case · {stateLabel(existing)}
              </button>
            ) : (
              <>
                <div className="still">
                  <span>Still using {it.name}?</span>
                  <div className="seg2">
                    <button className={decision === "keep" ? "on" : ""} onClick={() => onDecide("keep")}>
                      Yes, keep it
                    </button>
                    <button className={decision === "cancel" ? "on" : ""} onClick={() => onDecide("cancel")}>
                      No, cancel
                    </button>
                  </div>
                </div>
                {(() => {
                  const kind = decision === "cancel" ? "cancel" : it.status === "price_hike" ? "negotiate" : it.status === "matched" || it.status === "receipt_only" ? null : "cancel";
                  if (!kind) return <p className="by2">{decision === "keep" ? "Healthy and in use. Nothing for the agent to do." : "Tell subEX if you still use it."}</p>;
                  return (
                    <>
                      <p className="agent-plan">
                        {kind === "negotiate"
                          ? `The agent will write to ${it.name} support with your tenure and the exact old and new price, ask for your old price or a loyalty offer, then read each reply and plan the next move.`
                          : it.status === "ghost_charge"
                            ? "The agent will ask the merchant what this charge is, and ask to cancel and refund it if you never authorised it."
                            : it.status === "trial_converted"
                              ? "The agent will ask to cancel now and refund the charge since your trial ended."
                              : `The agent will ask ${it.name} to cancel at the end of this billing period and confirm in writing.`}
                      </p>
                      <button className="btn-dark2 wide" disabled={starting} onClick={onStart}>
                        {starting ? "Writing the first message…" : kind === "negotiate" ? "Start negotiation" : "Start cancellation"}
                      </button>
                    </>
                  );
                })()}
              </>
            )}
          </div>
        )}
      </aside>
    </>
  );
}
