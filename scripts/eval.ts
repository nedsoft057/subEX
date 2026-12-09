// Scores the extractors against labelled emails and statement lines.
//   npm run eval                       rules baseline only
//   GEMINI_API_KEY=... npm run eval    rules + Gemini
import { readFileSync, writeFileSync, existsSync } from "fs";
for (const f of [".env.local", ".env"]) {
  if (!existsSync(f)) continue;
  for (const line of readFileSync(f, "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}
import { runExtractEval as run, runVendorEval as runVendors, FIELDS_LIST as FIELDS } from "../lib/evalcore";
import { geminiModel } from "../lib/llm";

const cases = JSON.parse(readFileSync("data/eval/cases.json", "utf8"));

(async () => {
  const prev = existsSync("data/eval/results.json") ? JSON.parse(readFileSync("data/eval/results.json", "utf8")) : {};
  const out: Record<string, unknown> = { ranAt: new Date().toISOString(), cases: cases.length };
  console.log("rules baseline");
  out.rules = await run("rules");
  if (process.env.GEMINI_API_KEY) {
    console.log("gemini", geminiModel());
    out.gemini = await run("gemini");
  } else if (prev.gemini) {
    out.gemini = prev.gemini; // keep the last model run
    console.log("no GEMINI_API_KEY, keeping previous Gemini results");
  } else {
    console.log("no GEMINI_API_KEY, skipping Gemini");
  }
  console.log("vendor identification, rules");
  const vend: Record<string, unknown> = { rules: await runVendors("rules") };
  if (process.env.GEMINI_API_KEY) {
    console.log("vendor identification, gemini");
    vend.gemini = await runVendors("gemini");
  } else if (prev.vendors?.gemini) vend.gemini = prev.vendors.gemini;
  out.vendors = vend;
  writeFileSync("data/eval/results.json", JSON.stringify(out, null, 2));
  for (const k of ["rules", "gemini"] as const) {
    const r = out[k] as Awaited<ReturnType<typeof run>> | undefined;
    if (!r) continue;
    void 0;
    console.log(`${k.padEnd(7)} fully correct ${r.fullyCorrect}/${r.n}  ` + FIELDS.map((f) => `${f} ${(r.field[f] * 100).toFixed(0)}%`).join("  ") + `  engine ${r.endToEnd.correct}/${r.endToEnd.total}`);
  }
  for (const k of ["rules", "gemini"]) {
    const v = vend[k] as { vendorCorrect: number; subCorrect: number; n: number } | undefined;
    if (v) console.log(`vendors ${k.padEnd(7)} right vendor ${v.vendorCorrect}/${v.n}  right subscription call ${v.subCorrect}/${v.n}`);
  }
})();
