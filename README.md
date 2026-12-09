# subEX

**Know what you're paying. Know why it changed.**

Built by Favour Ndukwu for AI OpenBuild (Dec 2026).

You signed up for a $10 subscription. Your naira card gets charged ₦16,000. A few months later it's ₦20,000. Was it the exchange rate, a price increase, or a free trial that quietly became a paid plan? Your bank statement shows the charge but can't explain it. Your inbox has part of the story but doesn't know what actually left your account.

subEX brings the two together. It uses AI to read subscription receipts, billing updates, trial notices and payment emails, compares them with recurring card charges (converting currency at the live rate so exchange-rate differences aren't mistaken for price increases), and gives every subscription a verdict with the evidence behind it. When something needs action, it prepares the negotiation, cancellation or refund email. You review and send it yourself.

## What it does

| State | Meaning | Action |
|---|---|---|
| All good | Receipt and bank agree (after FX) | Shows what the card FX spread costs you |
| Price increase | Bank charge is above the receipt price by more than the FX allowance | Drafts a negotiation email |
| Trial converted | A free trial email, then card charges after the trial end date, no receipt | Drafts a cancel and refund email |
| Unexplained charge | Recurring card charge with no email at all | Drafts a "what is this charge?" email |
| Payment failed | A decline email after the last successful charge | Explains how to fix it |
| Not on this card | Receipt exists but no matching card charge (PayPal, app store, other card) | Informational |

## How the AI is used

1. **Extraction and classification (Gemini 2.5 Flash, JSON schema output).** Each email is classified as `receipt`, `price_change`, `payment_failed`, `trial_started` or `not_subscription`, and the model returns vendor, total amount (incl. VAT), currency, cycle, dates, a short evidence quote and a confidence score. The prompt is in `lib/extract.ts`.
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
- `npm test` checks every demo scenario lands in the right state at 1300, 1500 and 1800 NGN/USD, so the demo does not depend on today's rate.

Rules baseline: 14/26 emails fully correct, 7/9 engine verdicts correct. Run with a Gemini key to fill in the model column.

## Limitations

- A real price rise smaller than the FX allowance (default 6%) is treated as FX noise and missed.
- Bundled app store charges (`APPLE.COM/BILL`) cannot be split by vendor from the bank side.
- The naira card statement in demo mode is synthetic, generated at today's mid-market rate plus a 3.5% card spread. Adobe, Canva, Apple and Showmax lines are seeded scenarios and are labelled in the UI.
- Plaid does not cover Nigerian banks. Plaid mode runs in sandbox with Plaid's test merchants; a Nigerian open banking provider (Mono) is the production path.
- Only the first 6,000 characters of an email and the last 6 months of Gmail are read.

## Stack

Next.js 14 (App Router, TypeScript) on Vercel · Gemini API (REST) · Gmail API (read-only OAuth) · Plaid sandbox (`/transactions/sync`, `/transactions/recurring/get`) · open.er-api.com for FX · no database (tokens live in httpOnly cookies).

Pre-existing components: Next.js, React, the `plaid` SDK, Google fonts (Geist, Geist Mono, Instrument Serif), and brand logos from the open Iconify "logos", Simple Icons and Arcticons sets (saved in `public/logos`; each logo belongs to its brand). Everything in `lib/`, `app/`, `scripts/` and `data/` was written during the event.

## Pages

- `/` landing page with a live three-phone walkthrough (inbox, subEX, card) for each verdict
- `/app` the dashboard: ledger, verdict breakdown, detail drawer with the AI's evidence, drafted fixes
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

**Gmail:** in Google Cloud Console create a project, enable the Gmail API, configure the OAuth consent screen (External, Testing) and add your Gmail as a test user, then create an OAuth client of type Web application with redirect URI `https://YOUR-APP.vercel.app/api/auth/google/callback`. Set `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and `GOOGLE_REDIRECT_URI`.

## Team

Favour Ndukwu: solo builder (product, engineering, design, testing).
