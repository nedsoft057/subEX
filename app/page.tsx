"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Logo, Mark, Wordmark } from "./components";
import { logoFor } from "@/lib/logos";

type Tone = "red" | "violet" | "amber" | "blue" | "green";

type Scn = {
  key: string;
  tab: string;
  hint: string;
  merchant: string;
  inbox:
    | { kind: "mail"; from: string; subject: string; date: string; lines: { k: string; v: string; hl?: boolean; strike?: boolean }[] }
    | { kind: "empty"; query: string };
  bank: { rows: { m: string; d: string; a: string; hl?: boolean; dim?: boolean }[]; missing?: string };
  verdict: { label: string; tone: Tone; exp: string; got: string; conv?: string; gap: string; line: string; cta: string };
  draft: { subject: string; body: string };
};

const SCENES: Scn[] = [
  {
    key: "hike",
    tab: "Price hike",
    hint: "Adobe",
    merchant: "Adobe",
    inbox: {
      kind: "mail",
      from: "Adobe",
      subject: "Your Adobe invoice is ready",
      date: "Oct 14",
      lines: [
        { k: "Plan", v: "Photography (20GB)" },
        { k: "Billing", v: "Monthly" },
        { k: "Total", v: "US$9.99", hl: true },
        { k: "Next payment", v: "Nov 14" },
      ],
    },
    bank: {
      rows: [
        { m: "ADOBE *PHOTOGPHY PLAN", d: "14 Nov", a: "-₦17,636", hl: true },
        { m: "NETFLIX.COM", d: "2 Nov", a: "-₦7,000", dim: true },
        { m: "ADOBE *PHOTOGPHY PLAN", d: "14 Oct", a: "-₦14,106", dim: true },
      ],
    },
    verdict: { label: "Price hike", tone: "red", exp: "$9.99", got: "₦17,636", conv: "≈ $12.93", gap: "+29.4%", line: "Above the 6% card FX allowance. No price email in your inbox.", cta: "Draft negotiation" },
    draft: {
      subject: "Charged ₦17,636 instead of $9.99",
      body: "My receipts show $9.99 a month, but my card was charged ₦17,636 (about $12.93) on 14 Nov with no notice. Please refund the difference or restore my price.",
    },
  },
  {
    key: "trial",
    tab: "Forgotten trial",
    hint: "Canva",
    merchant: "Canva Pro",
    inbox: {
      kind: "mail",
      from: "Canva",
      subject: "Welcome to your Canva Pro free trial",
      date: "Oct 21",
      lines: [
        { k: "Trial", v: "30 days, free" },
        { k: "Trial ends", v: "Nov 20", hl: true },
        { k: "After trial", v: "$14.99 / month" },
      ],
    },
    bank: {
      rows: [
        { m: "CANVA* 04588-21 PRO", d: "21 Nov", a: "-₦21,163", hl: true },
        { m: "SPOTIFY P2C8A1F", d: "5 Nov", a: "-₦1,600", dim: true },
        { m: "NOTION LABS, INC.", d: "3 Nov", a: "-₦14,118", dim: true },
      ],
    },
    verdict: { label: "Trial converted", tone: "violet", exp: "Free trial", got: "₦21,163", conv: "≈ $15.51", gap: "Day 31", line: "Charged the day after the trial ended. No receipt since.", cta: "Cancel and refund" },
    draft: {
      subject: "Please cancel and refund: trial converted",
      body: "My free trial converted to paid on 21 Nov and I was charged ₦21,163. I have not used the paid plan. Please cancel now and refund the charge.",
    },
  },
  {
    key: "ghost",
    tab: "Ghost charge",
    hint: "Apple",
    merchant: "APPLE.COM/BILL",
    inbox: { kind: "empty", query: "apple.com bill" },
    bank: {
      rows: [
        { m: "APPLE.COM/BILL", d: "17 Nov", a: "-₦4,900", hl: true },
        { m: "APPLE.COM/BILL", d: "17 Oct", a: "-₦4,900", hl: true },
        { m: "APPLE.COM/BILL", d: "17 Sep", a: "-₦4,900", hl: true },
      ],
    },
    verdict: { label: "Ghost charge", tone: "amber", exp: "Nothing", got: "₦4,900", conv: "every month", gap: "3×", line: "Recurring on your card, nowhere in your inbox.", cta: "Ask what this is" },
    draft: {
      subject: "Unrecognised recurring charge of ₦4,900",
      body: "I see a recurring charge of ₦4,900 from APPLE.COM/BILL every month since September and cannot find an account for it. What is it for? If unauthorised, please cancel it.",
    },
  },
  {
    key: "failed",
    tab: "Failed payment",
    hint: "Notion",
    merchant: "Notion Plus",
    inbox: {
      kind: "mail",
      from: "Notion",
      subject: "Action needed: your payment was declined",
      date: "Dec 3",
      lines: [
        { k: "Amount", v: "$10.00" },
        { k: "Status", v: "Declined by bank", hl: true },
        { k: "Grace period", v: "14 days" },
      ],
    },
    bank: {
      rows: [
        { m: "No Notion charge in December", d: "", a: "", hl: true },
        { m: "NOTION LABS, INC.", d: "3 Nov", a: "-₦14,118", dim: true },
        { m: "NOTION LABS, INC.", d: "3 Oct", a: "-₦14,118", dim: true },
      ],
    },
    verdict: { label: "Payment failed", tone: "blue", exp: "$10.00", got: "Declined", conv: "3 Dec", gap: "14d left", line: "Your naira card blocked the dollar charge. Plus moves to Free soon.", cta: "How to fix" },
    draft: {
      subject: "Notion payment failed",
      body: "Notion could not charge your card for $10.00. Update the card in Notion billing, or switch to a dollar card if your naira card blocks USD payments.",
    },
  },
  {
    key: "ok",
    tab: "Healthy",
    hint: "ChatGPT",
    merchant: "ChatGPT Plus",
    inbox: {
      kind: "mail",
      from: "OpenAI",
      subject: "Your ChatGPT Plus receipt",
      date: "Dec 8",
      lines: [
        { k: "Subtotal", v: "$20.00", strike: true },
        { k: "VAT Nigeria 7.5%", v: "$1.50" },
        { k: "Total", v: "$21.50", hl: true },
      ],
    },
    bank: {
      rows: [
        { m: "OPENAI *CHATGPT SUBSCR", d: "8 Dec", a: "-₦30,359", hl: true },
        { m: "SPOTIFY P2C8A1F", d: "5 Dec", a: "-₦1,900", dim: true },
        { m: "NETFLIX.COM", d: "2 Dec", a: "-₦7,000", dim: true },
      ],
    },
    verdict: { label: "Healthy", tone: "green", exp: "$21.50", got: "₦30,359", conv: "≈ $22.25", gap: "+3.5%", line: "Matches the receipt. The 3.5% is your card's FX spread.", cta: "Looks good" },
    draft: {
      subject: "ChatGPT Plus is healthy",
      body: "Receipt and card agree. The AI read the $21.50 total with VAT, not the $20.00 subtotal, so no false alarm.",
    },
  },
];

const TICKER = ["Silent price hikes", "Forgotten trials", "Ghost charges", "Failed payments", "Card FX spread", "Nigerian VAT", "Gmail", "Plaid", "Gemini", "Naira and dollar"];

function Status() {
  return (
    <div className="ph-status">
      <span>9:41</span>
      <span className="ph-icons">
        <i /> <i /> <i />
      </span>
    </div>
  );
}

function InboxPhone({ s }: { s: Scn }) {
  return (
    <div className="phone side left">
      <div className="screen">
        <Status />
        <div className="app-head">
          <img className="app-ic" src="/logos/gmail.svg" alt="" />
          <b>Inbox</b>
        </div>
        {s.inbox.kind === "mail" ? (
          <div className="mail-view">
            <div className="mail-meta">
              <span className="avatar">{logoFor(s.inbox.from) ? <img src={logoFor(s.inbox.from)!} alt="" /> : s.inbox.from[0]}</span>
              <div>
                <b>{s.inbox.from}</b>
                <small>{s.inbox.date}</small>
              </div>
            </div>
            <div className="mail-subject">{s.inbox.subject}</div>
            <div className="mail-lines">
              {s.inbox.lines.map((l, i) => (
                <div key={l.k} className={"mline" + (l.hl ? " hl" : "") + (l.strike ? " strike" : "")} style={{ animationDelay: l.hl ? "0.35s" : `${0.05 * i}s` }}>
                  <span>{l.k}</span>
                  <b>{l.v}</b>
                </div>
              ))}
            </div>
            <div className="ai-chip">
              <img src="/logos/gemini.svg" alt="" /> Gemini read this email
            </div>
          </div>
        ) : (
          <div className="mail-view">
            <div className="searchbar">⌕ {s.inbox.query}</div>
            <div className="no-results">
              <div className="nr-icon">∅</div>
              <b>No receipts found</b>
              <small>No email from this merchant, ever.</small>
            </div>
          </div>
        )}
        <div className="earlier">
          <small>Earlier</small>
          {[["Netflix", "Your payment receipt"], ["Jumia", "Order receipt #318845521"], ["Spotify", "An update to your price"]].map(([f, t]) => (
            <div key={t} className="erow">
              <span className="eav">{logoFor(f) ? <img src={logoFor(f)!} alt="" /> : f[0]}</span>
              <div>
                <b>{f}</b>
                <small>{t}</small>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function BankPhone({ s }: { s: Scn }) {
  return (
    <div className="phone side right">
      <div className="screen">
        <Status />
        <div className="app-head">
          <span className="app-dot bank" />
          <b>Naira card</b>
        </div>
        <div className="card-mini">
          <small>Card •••• 4417</small>
          <b>₦284,510</b>
        </div>
        <div className="bank-label">Recurring</div>
        <div className="bank-rows">
          {s.bank.rows.map((r, i) => (
            <div key={i} className={"brow" + (r.hl ? " hl" : "") + (r.dim ? " dim" : "")} style={{ animationDelay: r.hl ? `${0.85 + i * 0.12}s` : "0s" }}>
              <span className="bic">{logoFor(r.m) ? <img src={logoFor(r.m)!} alt="" /> : "₦"}</span>
              <div className="bmain">
                <b>{r.m}</b>
                {r.d && <small>{r.d}</small>}
              </div>
              <span>{r.a}</span>
            </div>
          ))}
        </div>
        <div className="mini-chart">
          <small>Subscriptions, last 4 months</small>
          <div className="mc-bars">
            {[58, 64, 71, 92].map((h, n) => (
              <span key={n} style={{ height: `${h}%`, animationDelay: `${0.3 + n * 0.08}s` }} className={n === 3 ? "now" : ""} />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function AppPhone({ s, idx }: { s: Scn; idx: number }) {
  return (
    <Link href="/app" className="phone main" aria-label="Open the subEX dashboard">
      <div className="screen">
        <Status />
        <div className="app-head">
          <Mark size={14} />
          <b>subEX</b>
          <span className="pill-mini">Live check</span>
        </div>
        <div className="sx-total">
          <small>Spending</small>
          <b>₦92,982<em>/mo</em></b>
          <span className="leak-mini">₦36,646 leaking</span>
        </div>
        <div className={"verdict t-" + s.verdict.tone}>
          <div className="v-top">
            <span className="v-name">
              <span className="v-logo">{logoFor(s.merchant) && <img src={logoFor(s.merchant)!} alt="" />}</span>
              <b>{s.merchant}</b>
            </span>
            <span className="stamp-mini">{s.verdict.label}</span>
          </div>
          <div className="v-vs">
            <div>
              <small>Inbox says</small>
              <b>{s.verdict.exp}</b>
            </div>
            <span className="v-gap">{s.verdict.gap}</span>
            <div>
              <small>Bank says</small>
              <b>{s.verdict.got}</b>
              {s.verdict.conv && <small>{s.verdict.conv}</small>}
            </div>
          </div>
          <p>{s.verdict.line}</p>
          <span className="v-cta">{s.verdict.cta}</span>
        </div>
        <div className="sx-list">
          {SCENES.filter((x) => x.key !== s.key)
            .slice(0, 3)
            .map((x) => (
              <div key={x.key} className="sx-item">
                <span className="sx-logo">{logoFor(x.merchant) && <img src={logoFor(x.merchant)!} alt="" />}</span>
                <b>{x.merchant}</b>
                <span className={"dot t-" + x.verdict.tone} />
                <small>{x.verdict.label}</small>
              </div>
            ))}
        </div>
        <div className="tap-hint">{idx === 0 ? "Tap to open the dashboard" : "Open dashboard →"}</div>
      </div>
    </Link>
  );
}

function Stage() {
  const [i, setI] = useState(0);
  const [auto, setAuto] = useState(true);
  useEffect(() => {
    if (!auto) return;
    const t = setInterval(() => setI((x) => (x + 1) % SCENES.length), 5200);
    return () => clearInterval(t);
  }, [auto]);
  const s = SCENES[i];
  return (
    <section className="stage-wrap" id="how">
      <div className="tabs" role="tablist">
        {SCENES.map((x, n) => (
          <button
            key={x.key}
            role="tab"
            aria-selected={n === i}
            className={"tab" + (n === i ? " on" : "")}
            onClick={() => {
              setI(n);
              setAuto(false);
            }}
          >
            <b>{x.tab}</b>
            <small>{x.hint}</small>
            {n === i && auto && <span className="tab-bar" />}
          </button>
        ))}
      </div>
      <div className="stage">
        <div className="stage-inner" key={s.key}>
          <div className="col-label l">What the email says</div>
          <div className="col-label r">What the card says</div>
          <InboxPhone s={s} />
          <svg className="beam left" viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden>
            <path d="M0 20 H100" />
            <circle r="2.6" cy="20">
              <animate attributeName="cx" from="0" to="100" dur="1.4s" begin="0.4s" repeatCount="indefinite" />
            </circle>
          </svg>
          <AppPhone s={s} idx={i} />
          <svg className="beam right" viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden>
            <path d="M0 20 H100" />
            <circle r="2.6" cy="20">
              <animate attributeName="cx" from="100" to="0" dur="1.4s" begin="0.9s" repeatCount="indefinite" />
            </circle>
          </svg>
          <BankPhone s={s} />
        </div>
      </div>
      <p className="stage-cap">The middle phone is subEX. Left is your inbox, right is your card. Tap the middle one to open the real dashboard.</p>
    </section>
  );
}

function Flow() {
  // Inputs on the left, the engine in the middle, verdicts fanning out right.
  const outs: [string, string, number][] = [
    ["Healthy", "#16a34a", 40],
    ["Price hike", "#ea4b1f", 92],
    ["Trial converted", "#7c3aed", 144],
    ["Ghost charge", "#c47f10", 196],
    ["Payment failed", "#2563eb", 248],
    ["Not on this card", "#8b8b86", 300],
  ];
  return (
    <div className="flow">
      <svg viewBox="0 0 900 340" role="img" aria-label="Gmail and the card flow into the subEX engine, which assigns one of six verdicts">
        <defs>
          <marker id="ah" viewBox="0 0 6 6" refX="5" refY="3" markerWidth="6" markerHeight="6" orient="auto">
            <path d="M0 0 6 3 0 6Z" fill="#b9b9b3" />
          </marker>
        </defs>
        {/* wires */}
        <g className="wires">
          <path id="w1" d="M120 100 H230" />
          <path id="w2" d="M330 100 C390 100 400 170 470 170" />
          <path id="w3" d="M120 250 H230" />
          <path id="w4" d="M330 250 C390 250 400 170 470 170" />
          <path id="w5" d="M400 40 C430 40 440 150 470 165" strokeDasharray="3 4" />
          {outs.map(([, , y], n) => (
            <path key={n} id={"o" + n} d={`M590 170 C650 170 650 ${y} 700 ${y}`} />
          ))}
        </g>
        {/* travelling pulses */}
        {["w1", "w2", "w3", "w4"].map((id, n) => (
          <circle key={id} r="3.4" className="pulse">
            <animateMotion dur="2.4s" begin={`${n * 0.3}s`} repeatCount="indefinite">
              <mpath href={"#" + id} />
            </animateMotion>
          </circle>
        ))}
        {outs.map(([, c], n) => (
          <circle key={n} r="3.4" fill={c}>
            <animateMotion dur="2.4s" begin={`${1.2 + n * 0.35}s`} repeatCount="indefinite">
              <mpath href={"#o" + n} />
            </animateMotion>
          </circle>
        ))}
        {/* nodes */}
        <g className="node">
          <rect x="20" y="82" width="100" height="36" rx="8" />
          <text x="70" y="105">Gmail</text>
          <rect x="20" y="232" width="100" height="36" rx="8" />
          <text x="70" y="255">Card / Plaid</text>
          <rect x="230" y="82" width="100" height="36" rx="8" className="ai" />
          <text x="280" y="105" className="ai">Gemini reads</text>
          <rect x="230" y="232" width="100" height="36" rx="8" />
          <text x="280" y="255">Recurring</text>
          <rect x="350" y="24" width="100" height="32" rx="16" className="soft" />
          <text x="400" y="45">FX rate</text>
          <rect x="470" y="148" width="120" height="44" rx="10" className="dark" />
          <text x="530" y="175" className="dark">Match engine</text>
        </g>
        {outs.map(([l, c, y]) => (
          <g key={l} className="out">
            <rect x="700" y={y - 15} width="170" height="30" rx="15" style={{ stroke: c }} />
            <circle cx="718" cy={y} r="4.5" fill={c} />
            <text x="732" y={y + 4.5}>{l}</text>
          </g>
        ))}
        <text x="70" y="140" className="cap">receipts, trials, price notices</text>
        <text x="70" y="290" className="cap">what actually left</text>
        <text x="530" y="214" className="cap">deterministic, explainable</text>
      </svg>
    </div>
  );
}

const CATCH = SCENES;

function Catches() {
  const [i, setI] = useState(0);
  const s = CATCH[i];
  return (
    <section className="lp-sec catches" id="catches">
      <div className="eyebrow">What it catches</div>
      <h2>Five things your bank app will never tell you</h2>
      <div className="catch-grid">
        <div className="acc">
          {CATCH.map((x, n) => (
            <button key={x.key} className={"acc-item" + (n === i ? " on" : "")} onClick={() => setI(n)}>
              <span className="acc-title">
                <Logo name={x.merchant} size={30} />
                {x.tab}
                <span className={"dot t-" + x.verdict.tone} />
              </span>
              {n === i && <span className="acc-body">{x.verdict.line}</span>}
            </button>
          ))}
        </div>
        <div className="acc-panel">
          <div className="draft-card" key={s.key}>
            <div className="dc-top">
              <span className="dc-from">
                <Logo name={s.merchant} size={26} /> To {s.merchant} support
              </span>
              <span className={"stamp-mini t-" + s.verdict.tone}>{s.verdict.label}</span>
            </div>
            <b className="dc-subj">{s.draft.subject}</b>
            <p className="dc-body">{s.draft.body}</p>
            <div className="dc-btns">
              <span className="b-dark">Copy</span>
              <span className="b-light">Open in mail</span>
            </div>
            <small className="dc-note">
              <img src="/logos/gemini.svg" alt="" width={12} height={12} /> Drafted by Gemini. Nothing is sent without you.
            </small>
          </div>
        </div>
      </div>
    </section>
  );
}

function useInView<T extends Element>() {
  const ref = useRef<T>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => e.isIntersecting && setSeen(true), { threshold: 0.2 });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return [ref, seen] as const;
}

function Reveal({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  const [ref, seen] = useInView<HTMLDivElement>();
  return (
    <div ref={ref} className={"reveal " + (seen ? "in " : "") + className}>
      {children}
    </div>
  );
}

export default function Landing() {
  return (
    <div className="lp">
      <nav className="nav">
        <Link href="/" aria-label="subEX home">
          <Wordmark />
        </Link>
        <div className="nav-links">
          <a href="#how">How it works</a>
          <a href="#catches">What it catches</a>
          <Link href="/testing">Testing</Link>
        </div>
        <Link href="/app" className="nav-cta">
          Open app
        </Link>
      </nav>

      <header className="lp-hero">
        <div className="hero-badge">
          <span className="live" /> Built for naira cards paying dollar subscriptions
        </div>
        <h1>
          Subscriptions that
          <br />
          actually add up
        </h1>
        <p>subEX reads your receipts with AI, checks them against your card in naira and dollars, and flags every charge that does not match.</p>
        <div className="hero-ctas">
          <Link href="/app" className="btn-dark">
            Open the dashboard
          </Link>
          <a href="#how" className="btn-light">
            See how it works
          </a>
        </div>
        <small className="hero-small">Runs on a demo inbox and card. Connect Gmail when you are ready.</small>
      </header>

      <div className="ticker" aria-hidden>
        <div className="ticker-track">
          {[...TICKER, ...TICKER].map((t, n) => (
            <span key={n}>{t}</span>
          ))}
        </div>
      </div>

      <Stage />

      <section className="lp-sec">
        <Reveal>
          <div className="eyebrow">Under the hood</div>
          <h2>
            Two sources of truth,
            <br />
            one verdict
          </h2>
        </Reveal>
        <div className="cards3">
          <Reveal className="fcard">
            <b>Reads the email, not the subject line</b>
            <p>Gemini pulls the real total, VAT included, and ignores subtotals, old prices and promos.</p>
            <div className="illo illo-mail">
              <div className="row strike">
                <span>Subtotal</span>
                <span>$20.00</span>
              </div>
              <div className="row">
                <span>VAT 7.5%</span>
                <span>$1.50</span>
              </div>
              <div className="row hl">
                <span>Total</span>
                <span>$21.50</span>
              </div>
            </div>
          </Reveal>
          <Reveal className="fcard">
            <b>Speaks naira and dollar</b>
            <p>Every card charge is converted at today&apos;s rate, so FX spread never looks like a price hike.</p>
            <div className="illo illo-fx">
              <span className="fx-a">₦30,359</span>
              <span className="fx-arrow">
                <i />1 USD = ₦1,364
              </span>
              <span className="fx-b">$22.25</span>
            </div>
          </Reveal>
          <Reveal className="fcard">
            <b>Writes the fix for you</b>
            <p>One tap drafts the negotiation, cancellation or refund email with the exact numbers.</p>
            <div className="illo illo-draft">
              <div className="mini-draft">
                <i />
                <i />
                <i className="short" />
              </div>
              <span className="mini-btn">Draft</span>
            </div>
          </Reveal>
        </div>
        <Reveal>
          <Flow />
        </Reveal>
      </section>

      <Catches />

      <section className="lp-sec">
        <div className="eyebrow">Tested, not promised</div>
        <h2>Numbers that hold up</h2>
        <div className="stats">
          <Reveal className="stat">
            <b>26</b>
            <span>hand-labelled emails the AI is scored on, failures included</span>
          </Reveal>
          <Reveal className="stat">
            <b>6</b>
            <span>verdicts, each with the reasons written out</span>
          </Reveal>
          <Reveal className="stat">
            <b>0</b>
            <span>emails sent without you pressing send</span>
          </Reveal>
        </div>
      </section>

      <section className="quote">
        <blockquote>
          “Your bank knows what left.
          <br />
          Your inbox knows why.”
        </blockquote>
        <small>subEX reads both.</small>
      </section>

      <section className="lp-sec">
        <div className="eyebrow">Try it</div>
        <h2>See it run</h2>
        <div className="cta-cards">
          <div className="cta-card">
            <small>Demo</small>
            <b>Open the dashboard</b>
            <p>A sample inbox and a naira card with a hidden price hike, a forgotten trial and two ghost charges. Find them.</p>
            <Link href="/app" className="btn-dark sm">
              Open app
            </Link>
          </div>
          <div className="cta-card">
            <small>Proof</small>
            <b>Read how it&apos;s tested</b>
            <p>The AI against a regex baseline on 26 labelled emails, every miss shown.</p>
            <Link href="/testing" className="btn-light sm">
              See the eval
            </Link>
          </div>
        </div>
      </section>

      <footer className="lp-foot">
        <div className="foot-top">
          <Wordmark invert />
          <div className="foot-cols">
            <div>
              <b>Product</b>
              <Link href="/app">Dashboard</Link>
              <a href="#how">How it works</a>
              <a href="#catches">What it catches</a>
            </div>
            <div>
              <b>Proof</b>
              <Link href="/testing">Testing</Link>
              <a href="https://github.com/nedsoft057/subEX">GitHub</a>
            </div>
            <div>
              <b>Stack</b>
              <span>Gemini</span>
              <span>Gmail API</span>
              <span>Plaid sandbox</span>
            </div>
          </div>
        </div>
        <small>Built by Favour Ndukwu for AI OpenBuild 2026. Demo data is synthetic and labelled.</small>
      </footer>
    </div>
  );
}
