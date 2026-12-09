# Lookout

Watch and manage your company's WhatsApp groups from one web page: a Next.js dashboard, a Supabase database and a small WhatsApp connector.

```
WhatsApp ──► connector (Mac or Railway) ──► Supabase ◄── dashboard (Mac or Vercel) ◄── your team (email sign-in)
```

The connector keeps its WhatsApp login, its live status / QR code and the Connect-page buttons in Supabase, so the dashboard works the same wherever each part runs.

## 1. Supabase (once)
1. Create a project at supabase.com.
2. SQL Editor → run `supabase/schema.sql`, then `supabase/002_cloud.sql`, then `supabase/003_reply.sql`.
3. Project Settings → API keys: copy the **Project URL** and the **secret (service_role) key**. Keep the key secret.
4. Authentication → URL Configuration:
   - **Site URL**: your dashboard address (e.g. `https://lookout.vercel.app`).
   - **Redirect URLs**: add `https://lookout.vercel.app/auth/callback` (and `http://localhost:3000/auth/callback` to test sign-in locally).
5. Give your team access (SQL Editor):
   ```sql
   insert into dashboard_users (email, name) values ('asha@company.com', 'Asha');
   ```
   Emails in the dashboard's `ADMIN_EMAILS` setting can always sign in.

Supabase's built-in email sender is rate-limited (a few sign-in emails per hour). For a team, add your own SMTP under Authentication → Emails.

## 2. Host it (free for testing)

### Dashboard → Vercel (free Hobby plan)
1. vercel.com → Add New → Project → import this GitHub repo. Framework: Next.js; root directory: the repo root.
2. Environment variables: `SUPABASE_URL`, `SUPABASE_SERVICE_KEY`, `ADMIN_EMAILS` (your email), `SITE_URL` (the Vercel address, e.g. `https://lookout.vercel.app`).
3. Deploy, then put that address into Supabase's Site URL / Redirect URLs (step 1.4).

### Connector → Railway (free plan: $5 of usage a month, no card)
1. railway.com → New Project → Deploy from GitHub repo → this repo.
2. Service → Settings → **Root Directory**: `connector`. (It uses `connector/railway.json`: `npm start`, always restart.)
3. Variables: `SUPABASE_URL`, `SUPABASE_SERVICE_KEY`, `NUMBER_LABEL` (e.g. `Primary`), `ALERTS_ENABLED` (`false` until team_members is filled).
4. Deploy. Open the dashboard's **Connect WhatsApp** page: it shows "Running on Railway" and the QR code.

Only one connector may use the login at a time: if the Mac launcher is running, the Railway one waits until it stops (and vice versa). To move an existing Mac login to the cloud without rescanning, run the Mac launcher once after `002_cloud.sql`; it copies the login into Supabase.

WhatsApp is stricter with data-centre addresses than home internet. If the number gets restricted, run the connector on a Mac instead.

## 3. Run on your Mac instead
```bash
cp .env.local.example .env.local          # dashboard (add DASHBOARD_AUTH=off to skip sign-in locally)
cp connector/.env.example connector/.env  # connector
```
Put the URL and key in both files, then double-click **Lookout.command**. It starts both parts and opens http://localhost:3000/connect. Keep its window open; closing it stops everything.

## Using it
- **First run**: until a phone is linked, every visit lands on **Connect WhatsApp** — the QR code with the steps to follow on the phone. Scan it (WhatsApp → Linked devices → Link a device); once the groups are in, Lookout moves you to the dashboard by itself.
- **Connect WhatsApp**: **Sync groups now** forces a sync; **Link a different phone** forgets the login and shows a new code (this also happens automatically if the device is removed on the phone).
- **Dashboard**: groups sorted by what needs attention; refreshes every 20 seconds. Each group is **Escalate** (leadership should step in), **Overdue** (ops should reply now) or **On track**. A group escalates on escalation words (urgent, asap, down, refund, cancel...) or when a client waits more than twice its SLA; it goes overdue past its SLA. Messages from the linked phone or from people in `team_members` count as team replies and clear the flag. Tap a tile to filter, or search by group or owner.
- **Replying**: hit **Reply** on any group card, or open the group and use the box under the thread. The message goes to the whole group from the linked company number, and shows up in the thread a few seconds later like any other team reply. Needs `supabase/003_reply.sql` and a linked phone.
- A red banner appears on every page when the connector isn't running.

Leadership WhatsApp alerts: add your team, then set `ALERTS_ENABLED=true` on the connector.
```sql
insert into team_members (name, phone, role) values
  ('Asha', '919800000001', 'ops'),
  ('Ravi', '919800000002', 'leadership');
```
Phones are digits only, with country code.

Use a dedicated number: the connector uses an unofficial library (Baileys), and WhatsApp can restrict numbers it judges automated.

## Tests
```bash
cd connector && npm test           # alerts, local control server, WhatsApp login storage
cd .. && node src/lib/triage.test.ts   # flagging rules
```
