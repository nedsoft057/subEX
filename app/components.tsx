"use client";

import { useState } from "react";
import { faviconFor, logoFor } from "@/lib/logos";

// Shared brand pieces.

// The mark: a receipt and a bank card overlapping. The tick sits only where
// the two agree, which is the whole product in one picture.
export function Mark({ size = 30, invert = false }: { size?: number; invert?: boolean }) {
  const ink = invert ? "#f3f3f1" : "#0e0e0d";
  const paper = invert ? "#0e0e0d" : "#ffffff";
  return (
    <svg width={size * 1.25} height={size} viewBox="0 0 40 32" aria-hidden>
      <path d="M3 2.5h17a1.5 1.5 0 0 1 1.5 1.5v21l-2.6-1.8-2.6 1.8-2.6-1.8-2.6 1.8-2.6-1.8-2.6 1.8-2.6-1.8V4A1.5 1.5 0 0 1 3 2.5Z" fill={paper} stroke={ink} strokeWidth="1.6" strokeLinejoin="round" />
      <path d="M5.5 8h11M5.5 12h7" stroke={ink} strokeWidth="1.6" strokeLinecap="round" />
      <rect x="14" y="13" width="24" height="16.5" rx="3" fill={ink} />
      <rect x="14" y="16.6" width="24" height="2.6" fill={paper} opacity=".22" />
      <circle cx="21.3" cy="23.6" r="4.6" fill="#22c55e" />
      <path d="m19.2 23.7 1.5 1.5 2.9-3" fill="none" stroke="#fff" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function Wordmark({ invert = false }: { invert?: boolean }) {
  return (
    <span className={"wordmark" + (invert ? " inv" : "")}>
      <Mark size={22} invert={invert} />
      <span>
        sub<b>EX</b>
      </span>
    </span>
  );
}

// Brand logo in a soft tile: static logo, else the company's site icon, else the first letter.
export function Logo({ name, alt, domain, size = 34, className = "" }: { name: string; alt?: string | null; domain?: string | null; size?: number; className?: string }) {
  const [broken, setBroken] = useState(false);
  const src = logoFor(name, alt) || (!broken ? faviconFor(domain) : null);
  return (
    <span className={"logo " + className} style={{ width: size, height: size, borderRadius: size * 0.3 }}>
      {src ? (
        <img src={src} alt="" width={size * 0.58} height={size * 0.58} onError={() => setBroken(true)} referrerPolicy="no-referrer" />
      ) : (
        <b style={{ fontSize: size * 0.42 }}>{name.replace(/[^A-Za-z]/g, "")[0] || "?"}</b>
      )}
    </span>
  );
}
