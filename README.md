# subEX

**Find the subscriptions you forgot. Fight the price increases you never agreed to.**

Built by Favour Ndukwu for AI OpenBuild (Dec 2026).

Subscription creep is quiet: a trial that turns into a monthly charge, a plan that goes from $9.99 to $12.49 without notice, a line on your statement you can't place. Banks show the charge but not the story, and on a naira card a dollar price never matches the bank amount anyway.

subEX is a subscription auditor with an agent:

1. **Bring your statement.** Upload the PDF or CSV statement from your bank app (or use Plaid where it's available). PDFs are read in your browser, so a 100 page statement never leaves your device whole. Gmail is optional and adds receipts as evidence.
2. **AI works out who every charge is.** Gemini decodes descriptors like `PAYSTACK*MLTCH 0291` (DStv) or `SQSP* INV29381` (Squarespace), separates subscriptions from transfers and one-off shopping, and subEX finds the recurring ones.
3. **See and decide.** The dashboard shows every subscription, what changed, what renews next, and a verdict with the evidence behind it. One tap: still using it, or cancel.
4. **The agent takes it from there.** Keep means negotiate: it writes to support with your real tenure and the exact old and new price, asks for your old price or a loyalty offer, reads each reply (offer, refusal, stalling, done) and plans the next move. Cancel means cancel, with a refund request for converted trials and unrecognised charges. It never invents a discount, and **you approve every message** before it goes out (sent from your Gmail, or copied).

## The agent

- `lib/case.ts` holds the case file: facts the agent may use (tenure from the first charge, old and new price, payments, descriptor), the thread, and a rules-based fallback for reading replies and drafting.
- `lib/agent.ts` asks Gemini to write the opening message and, for each support reply, to classify it (`offer`, `refusal`, `stall`, `resolved`, `needs_info`), copy any offer verbatim, recommend the next move (`accept`, `counter`, `escalate`, `cancel`, `wait`, `close`) and draft the reply, using only the case facts.
- With Gmail connected (send permission), approved messages go from the user's own Gmail and the agent checks the thread for replies. Without it, the user copies the message and pastes the reply back. A "demo reply" button plays a scripted support conversation so the flow can be judged end to end.

## What it does

| State | Meaning | Action |
|---|---|---|
| All good | Receipt and bank agree (after FX) | Shows what the card FX spread costs you |
| Price increase | Bank charge is above the receipt price by more than the FX allowance | Drafts a negotiation email |
| Trial converted | A free trial email, then card charges after the trial end date, no receipt | Drafts a cancel and refund email |
| Unexplained charge | Recurring card charge with no email at all | Drafts a "what is this charge?" email |
| Payment failed | A decline email after the last successful charge | Fix payment link, or let it end (no email) |
| Not on this card | Receipt exists but no matching card charge (PayPal, app store, other card) | Informational |

## How the AI is used

0. **Vendor identification (Gemini, batched, JSON schema).** Each statement descriptor becomes a brand, a category, a subscription likelihood and a one-line reason. See `lib/vendors.ts` and `lib/statement.ts`.

1. **Extraction and classification (Gemini Flash, picked at runtime, JSON schema output).** Each email is classified as `receipt`, `price_change`, `payment_failed`, `trial_started` or `not_subscription`, and the model returns vendor, total amount (incl. VAT), currency, cycle, dates, a short evidence quote and a confidence score. The prompt is in `lib/extract.ts`.
2. **Action drafting (Gemini).** For each flagged item the model writes a short email using only the facts the engine produced. Nothing is sent. See `lib/draft.ts`.
3. **Matching is deliberately not AI.** Vendor matching (token set ratio + statement alias map), date matching (±3 days) and the state machine are deterministic so every verdict can be explained line by line in the UI. See `lib/fuzzy.ts` and `lib/reconcile.ts`.

If no API key is set, a regex extractor and template drafts take over. That baseline is also what the model is compared against in the eval.

### Example

Input (ChatGPT receipt, abridged): `Subtotal $20.00 · VAT - Nigeria (7.5%) $1.50 · Total $21.50`

Model output:
```json
{ "kind": "receipt", "vendor": "ChatGPT", "amount": 21.5, "currency": "USD", "cycle": "monthly",
  "charge_date": "2026-12-08", "next_date": "2027-01-08", "evidence": "Total $21.50", "confidence": 0.95 }
```
The regex baseline reads `$20.00` here, which makes an honest ₦ charge look like an 11% price hike.

## Testing

- `npm run eval` scores both extractors on 26 hand-labelled emails (`data/eval/cases.json`): demo inbox plus hard cases like processor receipts (Paystack hiding the vendor), forwarded mail, VAT and discount lines, refunds, GBP/EUR, weekly and yearly plans. It then feeds each extractor's output into the engine and checks the final verdicts. Results render at `/testing`.
- The eval also scores vendor identification on 20 labelled statement lines (`data/eval/descriptors.json`). Rules baseline: 17/20 right vendor, 16/20 right subscription call; it reads `PAYSTACK*MLTCH` as "Mltch".
- `npm test` checks every demo scenario lands in the right state at 1300, 1500 and 1800 NGN/USD, so the demo does not depend on today's rate.

Live eval (Dec 10, `gemini-3.8-flash`): Gemini 24/26 emails fully correct vs 14/26 for the rules baseline, 9/9 engine verdicts vs 7/9, and 20/20 statement vendors vs 17/20. On the free tier a back-to-back rerun scored lower (15/26) when quota ran short, so results can vary run to run.

## Limitations

- A real price rise smaller than the FX allowance (default 6%) is treated as FX noise and missed.
- App store charges (Google Play, Apple) are split per app by price and matched to receipts; a store charge with no receipt at that price stays unnamed.
- The naira card statement in demo mode is synthetic, generated at today's mid-market rate plus a 3.5% card spread. Adobe, Canva, Apple and Showmax lines are seeded scenarios and are labelled in the UI.
- Plaid does not cover Nigerian banks. Plaid mode runs in sandbox with Plaid's test merchants; a Nigerian open banking provider (Mono) is the production path.
- The agent cannot click through cancel pages; it writes to support and reads replies. Whether a discount comes back is up to the company.
- Only the first 6,000 characters of an email and the last 6 months of Gmail are read.

## Stack

Next.js 14 (App Router, TypeScript) on Vercel · Gemini API (REST) · Gmail API (OAuth: read receipts, send approved messages) · pdf.js for bank PDFs in the browser · Plaid sandbox (`/transactions/sync`, `/transactions/recurring/get`) · open.er-api.com for FX · no database (tokens live in httpOnly cookies).

Pre-existing components: Next.js, React, the `plaid` SDK, Google fonts (Geist, Geist Mono, Instrument Serif), and brand logos from the open Iconify "logos", Simple Icons and Arcticons sets (saved in `public/logos`; each logo belongs to its brand). Everything in `lib/`, `app/`, `scripts/` and `data/` was written during the event.

## Pages

- `/` landing page: three-phone walkthrough for each verdict, and the agent negotiating a price increase
- `/app` the dashboard: statement upload, every subscription with its verdict, upcoming renewals, evidence, keep or cancel, and agent cases
- `/testing` the eval results

## Run it

```bash
npm install
cp .env.example .env.local   # every key is optional
npm run dev
```

With no keys you get the demo inbox, the demo naira card and the rules extractor.

**Gemini:** create a key at aistudio.google.com, set `GEMINI_API_KEY`.

**Plaid sandbox:** sign up at dashboard.plaid.com, copy the sandbox `client_id` and `secret` into `PLAID_CLIENT_ID` / `PLAID_SECRET`. The app creates a sandbox Item server side with Plaid's `user_transactions_dynamic` test user.

**Gmail:** in Google Cloud Console create a project, enable the Gmail API, configure the OAuth consent screen (External, Testing) with the `gmail.readonly` and `gmail.send` scopes, add your Gmail as a test user, then create an OAuth client of type Web application with redirect URI `https://YOUR-APP.vercel.app/api/auth/google/callback`. Set `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and `GOOGLE_REDIRECT_URI`.

## Team

Favour Ndukwu: solo builder (product, engineering, design, testing).
