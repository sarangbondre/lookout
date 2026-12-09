-- Lookout schema (Supabase / Postgres)
create table if not exists wa_numbers (
  id uuid primary key default gen_random_uuid(),
  label text not null,
  phone text,
  status text not null default 'disconnected', -- disconnected | qr | connected
  created_at timestamptz default now()
);

create table if not exists groups (
  id uuid primary key default gen_random_uuid(),
  wa_number_id uuid references wa_numbers(id) on delete cascade,
  wa_group_id text unique not null,       -- e.g. 1203630...@g.us
  name text not null,
  kind text not null default 'client',    -- client | internal
  owner text,                             -- accountable team member
  sla_minutes int not null default 30,    -- max time a client message may wait
  muted boolean not null default false,
  announce boolean not null default false,  -- WhatsApp: only admins may post here
  archived boolean not null default false,  -- WhatsApp: archived on the phone
  can_send boolean not null default true,   -- may the linked number post here?
  created_at timestamptz default now()
);

create table if not exists messages (
  id uuid primary key default gen_random_uuid(),
  group_id uuid references groups(id) on delete cascade,
  wa_message_id text unique not null,
  sender_name text,
  sender_phone text,
  is_team boolean not null default false, -- true if sent by an org member
  body text,
  sent_at timestamptz not null,
  flagged boolean not null default false,
  flag_reason text,
  media jsonb                             -- how to fetch an image/file later; never the bytes
);
create index if not exists messages_group_time on messages(group_id, sent_at desc);

create table if not exists team_members (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  phone text unique not null,
  role text not null default 'ops'        -- ops | leadership
);

create table if not exists alerts (
  id uuid primary key default gen_random_uuid(),
  group_id uuid references groups(id) on delete cascade,
  severity text not null,                 -- warning | critical
  reason text not null,
  created_at timestamptz default now(),
  resolved_at timestamptz
);
