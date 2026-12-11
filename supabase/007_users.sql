-- People who can sign in, and the sessions that let them.
--
-- Lookout runs as one organisation per installation, so there is no tenant
-- column here: the install is the organisation. Multi-tenancy would mean row
-- level security on every table, and this product does not need it.

create table if not exists org (
  id int primary key default 1,
  name text not null default 'Your organization',
  created_at timestamptz not null default now(),
  -- One organisation per installation, enforced rather than assumed.
  constraint org_single_row check (id = 1)
);
insert into org (id) values (1) on conflict (id) do nothing;

create table if not exists users (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  name text,
  -- owner  : the one account that cannot be locked out; manages everyone
  -- admin  : manage people, groups and settings
  -- agent  : read every group and reply in them
  -- viewer : read only
  role text not null default 'agent',
  -- Deactivation keeps the row. Replies must stay attributed to whoever sent
  -- them after that person leaves, or the audit trail is worth nothing.
  active boolean not null default true,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz,
  deactivated_at timestamptz,
  constraint users_role_known check (role in ('owner', 'admin', 'agent', 'viewer')),
  -- Addresses are compared as written, so they are stored already lowered.
  constraint users_email_lowercase check (email = lower(email))
);

-- One-time sign-in links. Only the hash is kept: a stolen database gives no one
-- a way in, and an unused link cannot be replayed out of a backup.
create table if not exists login_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  token_hash text not null unique,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists login_tokens_user on login_tokens(user_id);

-- Live sessions, one row per signed-in browser. Hashed for the same reason, and
-- held here rather than in a signed token so that deactivating someone takes
-- effect on their next request instead of whenever a token happens to expire.
create table if not exists sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  token_hash text not null unique,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);
create index if not exists sessions_user on sessions(user_id);

comment on table users is 'Everyone who can sign in to this installation';
comment on column users.active is 'false = left the organisation; rows are kept so replies stay attributed';
comment on table sessions is 'Live sign-ins; deleting a row signs that browser out immediately';
