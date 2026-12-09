import type { RawEmail } from "./types";

// readonly to find receipts and read support replies; send so the agent can send what the user approved.
export const GMAIL_SCOPE = "https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/gmail.send";
export const GMAIL_QUERY =
  'newer_than:6m (category:purchases OR subject:(receipt OR invoice OR subscription OR "payment declined" OR "payment failed" OR "free trial" OR "price"))';

export function googleReady() {
  return Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
}

export function redirectUri(origin: string) {
  return process.env.GOOGLE_REDIRECT_URI || `${origin}/api/auth/google/callback`;
}

export function authUrl(origin: string, state: string) {
  const p = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID!,
    redirect_uri: redirectUri(origin),
    response_type: "code",
    scope: GMAIL_SCOPE,
    access_type: "offline", // refresh token keeps Gmail connected past the 1 hour access token
    prompt: "consent",
    state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${p}`;
}

export async function exchangeCode(code: string, origin: string) {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: process.env.GOOGLE_CLIENT_ID!,
      client_secret: process.env.GOOGLE_CLIENT_SECRET!,
      redirect_uri: redirectUri(origin),
      grant_type: "authorization_code",
    }),
  });
  if (!res.ok) throw new Error(`token exchange ${res.status}`);
  return (await res.json()) as { access_token: string; expires_in: number; scope?: string; refresh_token?: string };
}

export async function refreshAccess(refresh: string) {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ refresh_token: refresh, client_id: process.env.GOOGLE_CLIENT_ID!, client_secret: process.env.GOOGLE_CLIENT_SECRET!, grant_type: "refresh_token" }),
  });
  if (!res.ok) return null;
  return (await res.json()) as { access_token: string; expires_in: number; scope?: string };
}

type Part = { mimeType?: string; body?: { data?: string }; parts?: Part[] };

function b64(data: string) {
  return Buffer.from(data.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");
}

function htmlToText(html: string) {
  return html
    .replace(/<(script|style|head)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|tr|li|h\d)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#8358;|&#x20a6;/gi, "₦")
    .replace(/&#36;/g, "$")
    .replace(/&[a-z#0-9]+;/gi, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n")
    .trim();
}

function bodyOf(p: Part): { plain: string; html: string } {
  let plain = "";
  let html = "";
  const walk = (x: Part) => {
    if (x.mimeType === "text/plain" && x.body?.data) plain += b64(x.body.data);
    else if (x.mimeType === "text/html" && x.body?.data) html += b64(x.body.data);
    x.parts?.forEach(walk);
  };
  walk(p);
  return { plain, html };
}

export async function fetchReceipts(token: string, max = 30): Promise<RawEmail[]> {
  const h = { authorization: `Bearer ${token}` };
  const list = await fetch(
    `https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=${max}&q=${encodeURIComponent(GMAIL_QUERY)}`,
    { headers: h },
  );
  if (list.status === 401) throw new Error("GMAIL_AUTH");
  if (!list.ok) throw new Error(`gmail list ${list.status}`);
  const { messages = [] } = (await list.json()) as { messages?: { id: string }[] };

  // fetch messages 6 at a time instead of one by one
  const out: (RawEmail | null)[] = new Array(messages.length).fill(null);
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(6, messages.length) }, async () => {
      while (i < messages.length) {
        const idx = i++;
        const r = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${messages[idx].id}?format=full`, { headers: h });
        if (!r.ok) continue;
        const msg = (await r.json()) as { id: string; internalDate: string; payload: Part & { headers: { name: string; value: string }[] } };
        const hdr = (n: string) => msg.payload.headers.find((x) => x.name.toLowerCase() === n)?.value || "";
        const { plain, html } = bodyOf(msg.payload);
        // HTML is usually the richer copy for receipts; plain text is often a stub.
        const body = html ? htmlToText(html) : plain;
        out[idx] = {
          id: msg.id,
          from: hdr("from"),
          subject: hdr("subject"),
          date: new Date(Number(msg.internalDate)).toISOString().slice(0, 10),
          body: body.slice(0, 8000),
        };
      }
    }),
  );
  return out.filter((x): x is RawEmail => !!x);
}

// ---------- agent mail: send approved messages and read replies ----------

function b64url(s: string) {
  return Buffer.from(s, "utf8").toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function encodeHeader(v: string) {
  return /[^\x20-\x7e]/.test(v) ? `=?UTF-8?B?${Buffer.from(v, "utf8").toString("base64")}?=` : v;
}

export async function sendMail(token: string, m: { to: string; subject: string; body: string; threadId?: string; inReplyTo?: string }) {
  const lines = [
    `To: ${m.to}`,
    `Subject: ${encodeHeader(m.subject)}`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: 8bit",
    ...(m.inReplyTo ? [`In-Reply-To: ${m.inReplyTo}`, `References: ${m.inReplyTo}`] : []),
    "",
    m.body,
  ];
  const res = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ raw: b64url(lines.join("\r\n")), ...(m.threadId ? { threadId: m.threadId } : {}) }),
  });
  if (res.status === 401) throw new Error("GMAIL_AUTH");
  if (res.status === 403) throw new Error("GMAIL_SCOPE");
  if (!res.ok) throw new Error(`gmail send ${res.status}`);
  return (await res.json()) as { id: string; threadId: string };
}

export async function threadReplies(token: string, threadId: string) {
  const h = { authorization: `Bearer ${token}` };
  const prof = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/profile", { headers: h });
  if (prof.status === 401) throw new Error("GMAIL_AUTH");
  const me = ((await prof.json()) as { emailAddress?: string }).emailAddress?.toLowerCase() || "";
  const r = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/threads/${threadId}?format=full`, { headers: h });
  if (!r.ok) throw new Error(`gmail thread ${r.status}`);
  const t = (await r.json()) as { messages: { id: string; internalDate: string; payload: Part & { headers: { name: string; value: string }[] } }[] };
  return t.messages
    .map((msg) => {
      const hdr = (n: string) => msg.payload.headers.find((x) => x.name.toLowerCase() === n)?.value || "";
      const { plain, html } = bodyOf(msg.payload);
      const text = (plain || htmlToText(html)).split(/\n(On .+wrote:|-{2,} ?Original Message)/)[0].trim();
      return { id: msg.id, from: hdr("from"), messageId: hdr("message-id"), at: new Date(Number(msg.internalDate)).toISOString(), body: text.slice(0, 6000) };
    })
    .filter((m) => !m.from.toLowerCase().includes(me));
}
