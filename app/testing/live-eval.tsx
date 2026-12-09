"use client";

import { useState } from "react";

type Field = Record<string, number>;
type Run = {
  model: string | null;
  n: number;
  fullyCorrect: number;
  field: Field;
  avgMs: number;
  endToEnd: { correct: number; total: number; verdicts: { name: string; status: string; expected: string; ok: boolean }[] };
  rows: { id: string; subject: string; allOk: boolean; got: Record<string, unknown>; expected: Record<string, unknown>; score: Record<string, boolean>; error?: string }[];
};
type VRun = { n: number; vendorCorrect: number; subCorrect: number; rows: { descriptor: string; expected: string | null; got: string | null; why: string; vendorOk: boolean; subOk: boolean }[] };

const FIELDS = ["kind", "vendor", "amount", "currency", "cycle"];

export function LiveEval({ rules, rulesVendors }: { rules: { fullyCorrect: number; n: number; endToEnd: { correct: number; total: number } }; rulesVendors?: { vendorCorrect: number; n: number } }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [res, setRes] = useState<{ gemini: Run; vendors: VRun; ranAt: string } | null>(null);

  async function go() {
    setBusy(true);
    setErr(null);
    try {
      const r = await fetch("/api/eval", { method: "POST" });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || "Eval failed");
      setRes(j);
    } catch (e) {
      setErr(String((e as Error).message));
    } finally {
      setBusy(false);
    }
  }

  if (!res)
    return (
      <div className="live-eval">
        <p style={{ fontSize: 14, margin: "0 0 10px" }}>Run the same 26 emails and 20 statement lines through Gemini right now, live on this deployment.</p>
        <button className="btn-dark2" disabled={busy} onClick={go}>
          {busy ? "Running the AI eval… (up to a minute)" : "Run the AI eval now"}
        </button>
        {err && <p className="no" style={{ fontSize: 13 }}>{err}</p>}
      </div>
    );

  const g = res.gemini;
  const fellBack = g.rows.filter((r) => r.error).length;
  return (
    <div className="live-eval">
      <div className="t-big" style={{ color: "var(--blue)" }}>
        {g.fullyCorrect}/{g.n}
      </div>
      <p className="by">
        emails with every field right · rules got {rules.fullyCorrect}/{rules.n} · model {g.model}
        {fellBack ? ` · ${fellBack} could not be read (Gemini busy), counted as wrong` : ""}
      </p>
      {FIELDS.map((f) => (
        <div key={f}>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12 }}>
            <span>{f}</span>
            <span className="mono">{Math.round(g.field[f] * 100)}%</span>
          </div>
          <div className="bar ai">
            <div style={{ width: `${g.field[f] * 100}%` }} />
          </div>
        </div>
      ))}
      <p style={{ fontSize: 13 }}>
        Engine verdicts on the sample data: <b>{g.endToEnd.correct}/{g.endToEnd.total}</b> correct (rules {rules.endToEnd.correct}/{rules.endToEnd.total})
      </p>
      <p style={{ fontSize: 13 }}>
        Vendor identification: <b>{res.vendors.vendorCorrect}/{res.vendors.n}</b> right vendor, {res.vendors.subCorrect}/{res.vendors.n} right subscription call
        {rulesVendors ? ` (rules ${rulesVendors.vendorCorrect}/${rulesVendors.n})` : ""}
      </p>
      <details style={{ fontSize: 12.5 }}>
        <summary>Where the AI missed</summary>
        <ul>
          {g.rows
            .filter((r) => !r.allOk)
            .map((r) => (
              <li key={r.id}>
                <b>{r.subject}</b>: {r.error ? r.error : FIELDS.filter((f) => !r.score[f]).map((f) => `${f} got ${String(r.got[f])}, expected ${String(r.expected[f])}`).join("; ")}
              </li>
            ))}
          {res.vendors.rows
            .filter((r) => !r.vendorOk || !r.subOk)
            .map((r) => (
              <li key={r.descriptor}>
                <span className="mono">{r.descriptor}</span>: got {r.got ?? "not a merchant"}, expected {r.expected ?? "not a merchant"}
              </li>
            ))}
        </ul>
      </details>
      <p className="by">Ran {new Date(res.ranAt).toUTCString()}. To keep these on the page, run npm run eval and commit data/eval/results.json.</p>
    </div>
  );
}
