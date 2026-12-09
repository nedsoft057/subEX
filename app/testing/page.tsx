import results from "@/data/eval/results.json";

type Row = {
  id: string;
  tag: string;
  subject: string;
  expected: Record<string, unknown>;
  got: Record<string, unknown>;
  score: Record<string, boolean>;
  allOk: boolean;
};
type Run = {
  extractor: string;
  model: string | null;
  n: number;
  fullyCorrect: number;
  field: Record<string, number>;
  avgMs: number;
  endToEnd: { correct: number; total: number; verdicts: { name: string; status: string; expected: string; ok: boolean }[] };
  rows: Row[];
};

const R = results as unknown as { ranAt: string; cases: number; rules: Run; gemini?: Run };
const FIELDS = ["kind", "vendor", "amount", "currency", "cycle"];

export const metadata = { title: "subEX: how we tested it" };

function Bars({ run, ai }: { run: Run; ai?: boolean }) {
  return (
    <>
      {FIELDS.map((f) => (
        <div key={f}>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12 }}>
            <span>{f}</span>
            <span className="mono">{Math.round(run.field[f] * 100)}%</span>
          </div>
          <div className={"bar" + (ai ? " ai" : "")}>
            <div style={{ width: `${run.field[f] * 100}%` }} />
          </div>
        </div>
      ))}
    </>
  );
}

function show(v: unknown) {
  if (v == null) return "null";
  return String(v);
}

export default function Testing() {
  const g = R.gemini;
  const r = R.rules;
  return (
    <main className="wrap">
      <header className="top">
        <a href="/" className="mark" style={{ textDecoration: "none" }}>← subEX</a>
        <span className="model">eval run {new Date(R.ranAt).toUTCString().slice(5, 22)}</span>
      </header>

      <section className="hero">
        <div className="kicker">How we tested it</div>
        <div className="big" style={{ fontSize: "clamp(36px, 8vw, 56px)" }}>
          {R.cases} labelled emails, <em>two extractors</em>
        </div>
        <p className="hero-sub">
          Every email has a hand-written correct answer. We run the rule-based baseline and the AI model over all of them, score each field, then feed each extractor&apos;s output into the reconciliation engine and check whether the final verdicts are right. Run it yourself with <span className="mono">npm run eval</span>.
        </p>
      </section>

      <div className="t-grid">
        <div className="t-card">
          <h3>Rules baseline (regex)</h3>
          <div className="t-big">{r.fullyCorrect}/{r.n}</div>
          <p className="by">emails with every field right</p>
          <Bars run={r} />
          <p style={{ fontSize: 13 }}>Engine verdicts on the demo: <b>{r.endToEnd.correct}/{r.endToEnd.total}</b> correct</p>
        </div>
        <div className="t-card">
          <h3>AI extractor {g?.model ? `(${g.model})` : ""}</h3>
          {g ? (
            <>
              <div className="t-big" style={{ color: "var(--blue)" }}>{g.fullyCorrect}/{g.n}</div>
              <p className="by">emails with every field right · avg {g.avgMs} ms</p>
              <Bars run={g} ai />
              <p style={{ fontSize: 13 }}>Engine verdicts on the demo: <b>{g.endToEnd.correct}/{g.endToEnd.total}</b> correct</p>
            </>
          ) : (
            <p style={{ fontSize: 14 }}>Not run on this deployment yet. Set <span className="mono">GEMINI_API_KEY</span> and run <span className="mono">npm run eval</span>.</p>
          )}
        </div>
      </div>

      <h2 style={{ fontFamily: "var(--serif)", fontWeight: 400, fontSize: 28, margin: "26px 0 8px" }}>Where the rules break</h2>
      <p style={{ fontSize: 14, color: "var(--ink-2)" }}>
        With regex, the engine raises false alarms: it grabs the $20.00 subtotal on the ChatGPT receipt instead of the $21.50 total with Nigerian VAT, and it never registers Spotify&apos;s price-change notice, so honest charges look like price hikes. Reading the email properly is what keeps the alerts trustworthy.
      </p>
      <div className="tscroll" style={{ marginTop: 10 }}>
        <table className="t">
          <thead>
            <tr><th>Subscription</th><th>Should be</th><th>Rules</th>{g && <th>AI</th>}</tr>
          </thead>
          <tbody>
            {r.endToEnd.verdicts.map((v) => {
              const gv = g?.endToEnd.verdicts.find((x) => x.name.toLowerCase().split(" ")[0] === v.name.toLowerCase().split(" ")[0]);
              return (
                <tr key={v.name}>
                  <td>{v.name}</td>
                  <td className="mono">{v.expected}</td>
                  <td className={"mono " + (v.ok ? "ok" : "no")}>{v.status}</td>
                  {g && <td className={"mono " + (gv?.ok ? "ok" : "no")}>{gv?.status ?? "missing"}</td>}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <h2 style={{ fontFamily: "var(--serif)", fontWeight: 400, fontSize: 28, margin: "26px 0 8px" }}>Every case</h2>
      <div className="tscroll">
        <table className="t">
          <thead>
            <tr><th>Case</th><th>Expected</th><th>Rules got</th>{g && <th>AI got</th>}</tr>
          </thead>
          <tbody>
            {r.rows.map((row) => {
              const gr = g?.rows.find((x) => x.id === row.id);
              const cell = (x: Row) => (
                <td className="mono" style={{ fontSize: 11.5 }}>
                  {FIELDS.map((f) => (
                    <div key={f} className={x.score[f] ? "" : "no"}>{f}: {show(x.got[f])}</div>
                  ))}
                </td>
              );
              return (
                <tr key={row.id}>
                  <td><b>{row.subject}</b><div className="by">{row.id} · {row.tag}</div></td>
                  <td className="mono" style={{ fontSize: 11.5 }}>
                    {FIELDS.map((f) => <div key={f}>{f}: {show(row.expected[f])}</div>)}
                  </td>
                  {cell(row)}
                  {gr && cell(gr)}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <h2 style={{ fontFamily: "var(--serif)", fontWeight: 400, fontSize: 28, margin: "26px 0 8px" }}>Known limits</h2>
      <ul style={{ fontSize: 14, color: "var(--ink-2)" }}>
        <li>Price hike vs FX spread: a naira card adds its own markup, so any gap under the allowance (6% by default) is treated as FX noise. A real price rise smaller than that gets missed.</li>
        <li>Bundled app store charges (APPLE.COM/BILL) cannot be split by vendor from the bank side, so they show as ghost charges even when the receipt exists under the app&apos;s name.</li>
        <li>The demo card statement is synthetic and generated at today&apos;s rate; Adobe, Canva, Apple and Showmax lines are seeded scenarios. Plaid runs in sandbox with Plaid&apos;s test merchants.</li>
        <li>The extractor only sees the first 6,000 characters of an email and the last 6 months of Gmail.</li>
      </ul>
      <footer className="foot"><span>Built by Favour Ndukwu</span><a href="/">Back to the app →</a></footer>
    </main>
  );
}
