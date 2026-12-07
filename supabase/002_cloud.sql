-- GroupWatch: run once in the Supabase SQL Editor, after schema.sql.
-- Lets the connector run anywhere (your Mac or a cloud host) and adds dashboard sign-in.
-- Safe to run more than once.

-- WhatsApp login for the connector (instead of files in connector/auth).
create table if not exists wa_session (
  key text primary key,          -- 'creds' or '<type>-<id>' signal keys
  value jsonb not null,
  updated_at timestamptz not null default now()
);

-- Live connector status, shown on the Connect page. One row.
create table if not exists connector_status (
  id int primary key default 1 check (id = 1),
  status text not null default 'offline', -- starting | qr | connecting | connected | reconnecting | logged_out | offline
  qr text,                                -- latest QR code text while waiting for a scan
  qr_at timestamptz,
  phone text,
  label text,
  connected_at timestamptz,
  groups jsonb not null default '[]',     -- [{ id, name }]
  last_sync_at timestamptz,
  syncing boolean not null default false,
  messages_stored int not null default 0,
  last_message_at timestamptz,
  last_error text,
  log jsonb not null default '[]',        -- recent activity lines
  host text,                              -- where the connector runs
  heartbeat_at timestamptz                -- updated every few seconds while running
);
insert into connector_status (id) values (1) on conflict (id) do nothing;

-- Buttons on the Connect page ("Sync groups now", "Link a different phone") become commands.
create table if not exists connector_commands (
  id bigint generated always as identity primary key,
  action text not null check (action in ('sync', 'relink')),
  requested_by text,
  created_at timestamptz not null default now(),
  done_at timestamptz,
  result text
);
create index if not exists connector_commands_pending on connector_commands (created_at) where done_at is null;

-- Who may sign in to the dashboard. Add your team here.
create table if not exists dashboard_users (
  email text primary key check (email = lower(email)),
  name text,
  role text not null default 'member',   -- member | admin
  created_at timestamptz not null default now()
);
-- Add people with:  insert into dashboard_users (email, name) values ('name@company.com', 'Name');
-- Emails listed in the dashboard's ADMIN_EMAILS setting can always sign in.

-- Only the server (service key) touches these tables; block the public API.
alter table wa_session enable row level security;
alter table connector_status enable row level security;
alter table connector_commands enable row level security;
alter table dashboard_users enable row level security;
