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
  story: [string, string, string];
  catchTitle: string;
  catchBody: string;
  catchCta: string;
  draft: { subject: string; body: string };
};

const SCENES: Scn[] = [
  {
    key: "hike",
    tab: "Price increase",
    story: ["You agreed to pay $9.99 a month.", "Your card was charged ₦17,636.", "That is $12.93 at today's rate. 29% more, well past what the exchange rate explains."],
    catchTitle: "Unexpected price increases",
    catchBody: "Your receipt says $9.99, but your card is being charged considerably more. subEX checks the exchange rate and looks for an actual pricing change.",
    catchCta: "Let the agent negotiate",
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
    verdict: { label: "Price increase", tone: "red", exp: "$9.99", got: "₦17,636", conv: "≈ $12.93", gap: "+29.4%", line: "Above the 6% card FX allowance. No price email in your inbox.", cta: "Draft negotiation" },
    draft: {
      subject: "Charged ₦17,636 instead of $9.99",
      body: "My receipts show $9.99 a month, but my card was charged ₦17,636 (about $12.93) on 14 Nov with no notice. Please refund the difference or restore my price.",
    },
  },
  {
    key: "trial",
    tab: "Trial converted",
    story: ["Your free trial ended on 20 Nov.", "Your card was charged ₦21,163 on 21 Nov.", "The trial quietly became a paid plan, and no receipt ever reached your inbox."],
    catchTitle: "Forgotten free trials",
    catchBody: "That free trial you signed up for weeks ago? It might have quietly become another monthly expense.",
    catchCta: "Let the agent cancel and ask for a refund",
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
    tab: "Unexplained charge",
    story: ["Your inbox has nothing from this merchant.", "Your card pays APPLE.COM/BILL ₦4,900 every month.", "Three months of a charge with no receipt, no trial and no explanation."],
    catchTitle: "Unexplained recurring charges",
    catchBody: "Money keeps leaving your account, but there is no matching subscription receipt in your inbox.",
    catchCta: "Let the agent ask the merchant",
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
    verdict: { label: "Unexplained", tone: "amber", exp: "Nothing", got: "₦4,900", conv: "every month", gap: "3×", line: "Recurring on your card, nowhere in your inbox.", cta: "Ask what this is" },
    draft: {
      subject: "Unrecognised recurring charge of ₦4,900",
      body: "I see a recurring charge of ₦4,900 from APPLE.COM/BILL every month since September and cannot find an account for it. What is it for? If unauthorised, please cancel it.",
    },
  },
  {
    key: "failed",
    tab: "Failed payment",
    story: ["Notion emailed: your $10 payment was declined.", "Your card shows no Notion charge in December.", "Your naira card blocked a dollar payment. You have 14 days before the plan drops."],
    catchTitle: "Failed payments",
    catchBody: "Your subscription sent a payment notification, but your card did not complete the charge.",
    catchCta: "See what needs attention",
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
    tab: "All good",
    story: ["Your receipt says $21.50, VAT included.", "Your card was charged ₦30,359.", "That is $22.25 at today's rate. The 3.5% is your card's FX spread, not a price change."],
    catchTitle: "Charges that actually make sense",
    catchBody: "Not every difference is a problem. Sometimes the exchange rate explains it. subEX shows you the difference instead of raising a false alarm.",
    catchCta: "See the breakdown",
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
    verdict: { label: "All good", tone: "green", exp: "$21.50", got: "₦30,359", conv: "≈ $22.25", gap: "+3.5%", line: "Matches the receipt. The 3.5% is your card's FX spread.", cta: "Looks good" },
    draft: {
      subject: "ChatGPT Plus is healthy",
      body: "Receipt and card agree. The AI read the $21.50 total with VAT, not the $20.00 subtotal, so no false alarm.",
    },
  },
];

const TICKER = ["Forgotten trials", "Silent price increases", "Unexplained charges", "Vendor identification", "Negotiation", "Cancellation", "Exchange-rate differences", "Upcoming renewals", "Naira and dollar", "You approve every send"];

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
              <span className="spark" /> AI read this email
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
          <span className="leak-mini">₦36,646 worth a closer look</span>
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
              <small>Expected</small>
              <b>{s.verdict.exp}</b>
            </div>
            <span className="v-gap">{s.verdict.gap}</span>
            <div>
              <small>Charged</small>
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
    <section className="stage-wrap" id="story">
      <div className="stage-head">
        <div className="eyebrow">Here&apos;s where things get interesting</div>
        <h2>One subscription. Two different stories.</h2>
      </div>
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
          <div className="col-label l">What your inbox says</div>
          <div className="col-label m">What subEX finds</div>
          <div className="col-label r">What your card actually says</div>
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
      <div className="story" key={"st" + s.key}>
        <div className="story-line"><span className="sl-tag mail">Inbox</span>{s.story[0]}</div>
        <div className="story-line"><span className="sl-tag card">Card</span>{s.story[1]}</div>
        <div className={"story-line verdict-line t-" + s.verdict.tone}><span className="sl-tag sx">subEX</span>{s.story[2]}</div>
      </div>
      <p className="stage-cap">Watch subEX compare the receipt with the actual charge and explain where things don&apos;t add up. Tap the middle phone to open the dashboard.</p>
    </section>
  );
}

type Beat =
  | { t: "agent"; title: string; body: string }
  | { t: "support"; body: string }
  | { t: "read"; kind: string; tone: string; text: string; next: string }
  | { t: "done"; text: string };

const BEATS: Beat[] = [
  { t: "agent", title: "Price increase on my Adobe subscription", body: "I have been with Adobe since September 2026. My plan was $9.99, but my latest charge was ₦17,636 (about $12.93), with no notice of a price change. Could you restore my previous price, or tell me what loyalty offers are available?" },
  { t: "support", body: "Thanks for reaching out! I've passed this to our billing team. Expect a reply within 48 hours. Ticket #48213." },
  { t: "read", kind: "Holding", tone: "amber", text: "They gave a timeline.", next: "Wait. No reply needed yet." },
  { t: "support", body: "We can't roll back the price, but as a valued member we can offer 20% off for 6 months, bringing it to $9.99 a month." },
  { t: "read", kind: "Offer", tone: "green", text: "20% off for 6 months, back to $9.99.", next: "Accept and ask for written confirmation." },
  { t: "agent", title: "Re: Price increase", body: "Thank you, I would like to accept 20% off for the next 6 months. Please confirm by email that it has been applied." },
  { t: "support", body: "Done! The discount will show on your next invoice." },
  { t: "done", text: "Adobe: back to $9.99 a month for 6 months" },
];

function AgentShow() {
  const [n, setN] = useState(0);
  const [ref, seen] = useInView<HTMLDivElement>();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!seen) return;
    const t = setTimeout(() => setN((x) => (x >= BEATS.length + 3 ? 0 : x + 1)), n === 0 ? 500 : n >= BEATS.length ? 1600 : 1500);
    return () => clearTimeout(t);
  }, [n, seen]);
  useEffect(() => {
    const el = box.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [n]);
  return (
    <section className="lp-sec agent-sec" id="agent">
      <div className="agent-grid">
        <div>
          <div className="eyebrow">The part most trackers skip</div>
          <h2>It doesn&apos;t just flag the charge. It handles the conversation.</h2>
          <ul className="ticks">
            <li>Writes from real facts: how long you have paid, and the exact old and new price.</li>
            <li>Reads every reply from support: an offer, a refusal, stalling, or done.</li>
            <li>Plans the next move: accept, counter once, ask for the retention team, or cancel.</li>
            <li>Never invents a discount, and never sends without your approval.</li>
          </ul>
          <Link href="/app" className="btn-dark sm">
            Try it on the demo statement
          </Link>
        </div>
        <div className="agent-phone" ref={ref}>
          <div className="ap-head">
            <Logo name="Adobe" size={26} />
            <div>
              <b>Adobe</b>
              <small>Negotiation · run by subEX</small>
            </div>
            <span className={"ap-state" + (n >= BEATS.length ? " done" : "")}>{n >= BEATS.length ? "Resolved" : n === 0 ? "Starting" : "In progress"}</span>
          </div>
          <div className="ap-thread" ref={box}>
            {BEATS.slice(0, n).map((b, i) =>
              b.t === "agent" ? (
                <div key={i} className="ap-msg me">
                  <small>Agent draft · you approved</small>
                  <b>{b.title}</b>
                  <p>{b.body}</p>
                </div>
              ) : b.t === "support" ? (
                <div key={i} className="ap-msg them">
                  <small>Adobe support</small>
                  <p>{b.body}</p>
                </div>
              ) : b.t === "read" ? (
                <div key={i} className={"ap-read t-" + b.tone}>
                  <span className="spark" /> <b>subEX read this:</b> {b.kind}. {b.text} <span className="ap-next">Next: {b.next}</span>
                </div>
              ) : (
                <div key={i} className="ap-done">✓ {b.text}</div>
              ),
            )}
            {n > 0 && n < BEATS.length && <div className="ap-typing"><i /><i /><i /></div>}
          </div>
        </div>
      </div>
    </section>
  );
}

function Flow() {
  // Inputs on the left, the engine in the middle, verdicts fanning out right.
  const outs: [string, string, number][] = [
    ["All good", "#16a34a", 40],
    ["Price increase", "#ea4b1f", 92],
    ["Trial converted", "#7c3aed", 144],
    ["Unexplained charge", "#c47f10", 196],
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
          <text x="70" y="255">Bank statement</text>
          <rect x="230" y="82" width="100" height="36" rx="8" className="ai" />
          <text x="280" y="105" className="ai">Gemini reads</text>
          <rect x="222" y="232" width="116" height="36" rx="8" className="ai" />
          <text x="280" y="255" className="ai">Gemini: who is it?</text>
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
        <text x="70" y="140" className="cap">receipts, notices</text>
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
      <div className="eyebrow">Money you might be overlooking</div>
      <h2>It&apos;s the little charges that deserve a closer look</h2>
      <div className="catch-grid">
        <div className="acc">
          {CATCH.map((x, n) => (
            <button key={x.key} className={"acc-item" + (n === i ? " on" : "")} onClick={() => setI(n)}>
              <span className="acc-title">
                <Logo name={x.merchant} size={30} />
                {x.catchTitle}
                <span className={"dot t-" + x.verdict.tone} />
              </span>
              {n === i && (
                <span className="acc-body">
                  {x.catchBody}
                  <span className="acc-cta">{x.catchCta} →</span>
                </span>
              )}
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
          <a href="#testing">Testing</a>
        </div>
        <Link href="/app" className="nav-cta">
          Open subEX
        </Link>
      </nav>

      <header className="lp-hero">
        <div className="hero-badge">
          <span className="live" /> A subscription auditor with an agent that negotiates
        </div>
        <h1>
          Find the subscriptions you forgot.
          <br />
          <span className="h1-soft">Fight the price increases you never agreed to.</span>
        </h1>
        <p>subEX reads your bank statement, works out who every charge really is, and catches forgotten trials, silent price increases and charges you never signed up for. Then its agent writes to support, reads their replies and negotiates for you. You approve every message.</p>
        <div className="hero-ctas">
          <Link href="/app" className="btn-dark">
            Explore your subscriptions
          </Link>
          <a href="#agent" className="btn-light">
            Watch the agent negotiate
          </a>
        </div>
        <small className="hero-small">
          <em>Works with a statement export from your bank. Built with naira and dollar subscriptions in mind.</em>
        </small>
      </header>

      <div className="ticker" aria-hidden>
        <div className="ticker-track">
          {[...TICKER, ...TICKER].map((t, n) => (
            <span key={n}>{t}</span>
          ))}
        </div>
      </div>

      <Stage />

      <AgentShow />

      <section className="lp-sec" id="how">
        <Reveal>
          <div className="eyebrow">How it works</div>
          <h2>
            From a messy statement
            <br />
            to a sorted subscription.
          </h2>
        </Reveal>
        <div className="cards4">
          <Reveal className="fcard">
            <span className="step-n">01</span>
            <b>Bring your statement</b>
            <p>Upload the CSV export from your bank, or connect a bank where Plaid is available. Add Gmail if you want receipts as evidence.</p>
            <div className="illo illo-mail">
              <div className="row"><span>14/11 ADOBE *PHOTOGPHY</span><span>17,636</span></div>
              <div className="row"><span>11/11 PAYSTACK*MLTCH</span><span>19,000</span></div>
              <div className="row"><span>05/11 NIP TRF TO MUM</span><span>25,000</span></div>
            </div>
          </Reveal>
          <Reveal className="fcard">
            <span className="step-n">02</span>
            <b>AI works out who every charge is</b>
            <p>Statement lines are cryptic. The AI strips processor prefixes, decodes abbreviations and separates subscriptions from transfers and one-off shopping.</p>
            <div className="illo illo-vid">
              <span className="vid-raw">PAYSTACK*MLTCH 0291</span>
              <span className="fx-arrow"><i />AI</span>
              <span className="vid-out"><Logo name="DStv" size={22} /> DStv</span>
            </div>
          </Reveal>
          <Reveal className="fcard">
            <span className="step-n">03</span>
            <b>You decide: keep or cancel</b>
            <p>subEX shows every subscription, what it costs, what changed and when it renews next. One tap tells the agent what you want.</p>
            <div className="illo illo-keep">
              <span className="keep-q"><Logo name="Adobe" size={22} /> Still using Adobe?</span>
              <span className="keep-btns"><i className="on">Yes, keep it</i><i>No, cancel</i></span>
            </div>
          </Reveal>
          <Reveal className="fcard">
            <span className="step-n">04</span>
            <b>The agent takes it from there</b>
            <p>It writes to support, reads each reply and plans the next move. Keep means negotiate, cancel means cancel. You approve every message before it goes.</p>
            <div className="illo illo-draft">
              <div className="mini-draft"><i /><i /><i className="short" /></div>
              <span className="mini-btn">Approve</span>
            </div>
          </Reveal>
        </div>
      </section>

      <Catches />

      <section className="lp-sec" id="tech">
        <div className="tech-grid">
          <Reveal>
            <div className="eyebrow">Behind every verdict</div>
            <h2>AI reads the context. The numbers do the talking.</h2>
            <p className="lead">AI does the reading and the writing. A deterministic engine does the matching and the maths, so verdicts are repeatable.</p>
            <ul className="ticks">
              <li>Gemini identifies vendors from cryptic statement lines, and reads receipts, price notices, trial and payment emails as evidence.</li>
              <li>A matching engine compares what was extracted against recurring card transactions.</li>
              <li>Live FX conversion separates currency movement from actual price changes.</li>
              <li>The agent reads support replies and plans the next move, using only facts subEX has verified.</li>
              <li>Every verdict comes with an explanation you can inspect.</li>
            </ul>
            <p className="lead strong">No mysterious verdicts. You can see what subEX found and why.</p>
          </Reveal>
        </div>
        <Reveal>
          <Flow />
        </Reveal>
      </section>

      <section className="lp-sec" id="testing">
        <div className="test-band">
          <div>
            <div className="eyebrow">Built to be questioned</div>
            <h2>We test the misses, too.</h2>
            <p className="lead">
              Subscription emails aren&apos;t always straightforward. Statement lines hide the merchant behind processor codes. Emails bundle purchases, include VAT or mention old prices. So subEX is scored against labelled cases for both, and every miss is shown.
            </p>
            <Link href="/testing" className="btn-dark sm">Explore the testing results</Link>
          </div>
          <div className="test-facts">
            <Reveal className="tf"><b>26</b><span>labelled email cases</span></Reveal>
            <Reveal className="tf"><b>20</b><span>labelled bank statement lines</span></Reveal>
            <Reveal className="tf"><b>All</b><span>failed cases and known limits shown</span></Reveal>
            <Reveal className="tf"><b>0</b><span>emails sent without your approval</span></Reveal>
          </div>
        </div>
      </section>

      <section className="quote closing">
        <h2 className="close-h">
          Your money leaves an account.
          <br />
          It shouldn&apos;t leave you guessing.
        </h2>
        <p>See every subscription in one place, find the ones you forgot, and let the agent handle the awkward emails. Stop losing track of your money, and the savings follow.</p>
        <div className="hero-ctas">
          <Link href="/app" className="btn-white2">Open subEX</Link>
          <a href="https://github.com/nedsoft057/subEX" className="btn-outline">Explore the project on GitHub</a>
        </div>
      </section>

      <footer className="lp-foot">
        <div className="foot-top">
          <div className="foot-brand">
            <Wordmark invert />
            <span>Your subscriptions, reconciled.</span>
          </div>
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
          </div>
        </div>
        <small>Built by Favour Ndukwu for AI OpenBuild 2026. Demo data is synthetic and labelled. Real integrations have their own availability and limitations.</small>
      </footer>
    </div>
  );
}
