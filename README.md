# GymFlow — WhatsApp Gym Automation

Gym fees, reminders and hisaab from one chat. Type `paid Rohit`, `report`
or `due` and the ledger updates — membership auto-renews, receipt is
generated, due members get 7/3/1-day reminders.

**Live demo:** https://siddhesh3586.github.io/gymflow-whatsapp-automation/

## Phase 1 (live now, in-browser)

Everything on the page genuinely works, stored in `localStorage`:

- **Chat bot simulator** — Hinglish + English commands: `paid <naam> [online]`,
  `report` / `hisaab`, `due` / `baaki`, `add <naam> <plan>`, `remind <naam>`, `help`.
  Unknown names/commands get friendly Hinglish errors, ambiguous names ask
  for the full name.
- **Members + QR join card** — join form (name, WhatsApp number, plan),
  printable QR card linking to the page's `#join` form, welcome message
  preview in chat. Sample members are labelled and are replaced by the
  first real member.
- **Reminder engine** — 7/3/1-day schedule per member from the due date;
  "Reminder preview" shows the exact WhatsApp message in chat with a
  wa.me deep link. Nothing is fake-sent.
- **UPI payment links** — real `upi://pay` intent format with an editable
  UPI ID (demo placeholder until the owner enters their own), cash/online
  mark-paid, auto-renew extends expiry by plan months, receipt generated.
- **PIN dashboard** (demo PIN `1234`, local only) — active members,
  due ≤ 7 days, this month's collection, pending amount, searchable /
  filterable members table, CSV export, editable gym name + plan prices.

## Live Dashboard (synced with the WhatsApp bot)

The **🔴 Live** section on the site shows the real database — the same
members/payments the WhatsApp bot writes to. PIN-gated, auto-refresh
every 30 seconds, add-member form, cash/online mark-paid, search +
All/Active/Due/Expired filters, recent payments.

Worker API (all require header `x-dashboard-pin: <DASHBOARD_PIN>`):

- `GET /api/dashboard` — stats + members (expiry asc) + last 100 payments
- `POST /api/members` — `{name, phone?, plan, fees?}` add member
- `POST /api/payments` — `{member_id, method: cash|online}` renew + record

Setup: set the `DASHBOARD_PIN` secret on the Cloudflare worker
(`wrangler secret put DASHBOARD_PIN` or dashboard → Settings →
Variables and Secrets). Until it is set the API honestly returns
`501 not_configured`. The PIN is kept only in the browser tab's
`sessionStorage`; no secret lives in the frontend.

## Phase 2 (WhatsApp backend)

Real WhatsApp automation needs the owner's own accounts. The code is ready:

1. **Meta WhatsApp Business** — create a Meta app, add WhatsApp, get a
   business number, `WHATSAPP_TOKEN` and `WHATSAPP_PHONE_ID`. Create a
   template message for reminders (required outside the 24-hour window).
2. **Supabase** — create a free project, run `schema.sql`
   (members / payments / reminders, RLS on, service-role only).
3. **Cloudflare Workers** — deploy `worker.js`, set secrets:
   `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_ID`,
   `OWNER_NUMBERS`, `SUPABASE_URL`, `SUPABASE_SERVICE_KEY`, `DASHBOARD_PIN`.
   Paste `https://<worker>.workers.dev/webhook` into Meta's webhook
   settings and subscribe to `messages`.
4. **Payments** — UPI intent links work as-is; add Razorpay later if
   card/netbanking + auto-reconciliation is needed.
5. **Cron** — schedule the worker daily (e.g. 09:00 IST) so the
   `scheduled()` handler sends 7/3/1-day reminders.

Until those accounts exist and are connected, no message is sent
automatically — the page says so plainly.

## Tech

Vanilla HTML/CSS/JS, GSAP + ScrollTrigger enhancement layer (no-op on
CDN failure / reduced motion), qrcodejs for the join QR. Command parser
and ledger maths are unit-tested in Node (`app.js` exports the core).

Identity: iron plate gym floor — dark steel/rubber mat, chalk stencil
type, safety orange, weight-plate motifs.
