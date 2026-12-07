# GroupWatch

Watch and manage your company's WhatsApp groups from one web page. Next.js app + Supabase database + a small WhatsApp connector.

## 1. Supabase (once)
1. Create a project at supabase.com.
2. SQL Editor → paste and run `supabase/schema.sql` (creates wa_numbers, groups, messages, team_members, alerts).
3. Project Settings → API: copy the **Project URL** and the **service_role key**. Keep the key secret.

## 2. Configure
```bash
cp .env.local.example .env.local          # web app
cp connector/.env.example connector/.env  # connector
```
Put the URL and key in both files.

Add your team so the alerts can tell staff from clients (SQL Editor):
```sql
insert into team_members (name, phone, role) values
  ('Asha', '919800000001', 'ops'),
  ('Ravi', '919800000002', 'leadership');
```
Phones are digits only, with country code. Then set `ALERTS_ENABLED=true` in `connector/.env`.

## 3. Start GroupWatch (one click)
Double-click **GroupWatch.command** (a copy can live on the Desktop). It starts the WhatsApp connector and the dashboard together and opens http://localhost:3000/connect. Keep its window open; closing it stops everything.

On the **Connect WhatsApp** page:
1. Scan the QR code with the company phone (WhatsApp → Linked devices → Link a device).
2. Groups sync by themselves; **Sync groups now** forces it.
3. **Link a different phone / Get a new QR code** forgets the old login and shows a fresh code. If the device is removed from the phone, this happens automatically.

The top bar on every page shows whether WhatsApp is linked. The connector logs to `connector/connector.log` and serves its status on http://127.0.0.1:3001 (this Mac only).

Manual start, if needed: `cd connector && node --env-file=.env index.mjs`.

Use a dedicated number: the connector uses an unofficial library (Baileys), and WhatsApp can restrict numbers it judges automated.

## 4. The dashboard
http://localhost:3000 is the "needs attention" dashboard; click a group for its messages. (Manual start: `npm run dev`.)

## Tests
```bash
cd connector && node test-alerts.mjs
node test-control.mjs   # control server checks
cd .. && node src/lib/triage.test.ts   # flagging rules
```
