-- PAID EAGLE EYE, part 1 (Part of #8893): sign-in tables (Better Auth), the plan a workspace is on, its credit ledger, its settings and its own model key,
-- and the shared public feed. Rollback: drop table public_postings, workspace_secrets, workspace_settings, credit_ledger, billing_events, workspace_billing, ba_session, ba_account, ba_verification, ba_user cascade;
create table if not exists ba_user (
  id text primary key, name text not null, email text not null unique, "emailVerified" boolean not null default false,
  image text, "createdAt" timestamptz not null default now(), "updatedAt" timestamptz not null default now()
);
create table if not exists ba_session (
  id text primary key, "expiresAt" timestamptz not null, token text not null unique, "createdAt" timestamptz not null default now(),
  "updatedAt" timestamptz not null default now(), "ipAddress" text, "userAgent" text, "userId" text not null references ba_user(id) on delete cascade
);
create table if not exists ba_account (
  id text primary key, "accountId" text not null, "providerId" text not null, "userId" text not null references ba_user(id) on delete cascade,
  "accessToken" text, "refreshToken" text, "idToken" text, "accessTokenExpiresAt" timestamptz, "refreshTokenExpiresAt" timestamptz,
  scope text, password text, "createdAt" timestamptz not null default now(), "updatedAt" timestamptz not null default now()
);
create table if not exists ba_verification (
  id text primary key, identifier text not null, value text not null, "expiresAt" timestamptz not null,
  "createdAt" timestamptz not null default now(), "updatedAt" timestamptz not null default now()
);
create index if not exists ba_session_user on ba_session("userId");
create index if not exists ba_account_user on ba_account("userId");
create index if not exists ba_verification_identifier on ba_verification(identifier);
-- the auth tables are the sign-in layer's own: the per-workspace role never touches them
alter table ba_user enable row level security; alter table ba_session enable row level security;
alter table ba_account enable row level security; alter table ba_verification enable row level security;
do $$ declare t text; begin foreach t in array array['ba_user','ba_session','ba_account','ba_verification'] loop
  execute format('create policy owner_all on %I to eagleeye_owner using (true) with check (true)', t);
  execute format('alter table %I force row level security', t);
end loop; end $$;

-- which plan a workspace is on: written only by the billing code (ee_set_plan), read by its own workspace
create table if not exists workspace_billing (
  workspace_id uuid primary key references workspaces(id),
  plan text not null default 'free' check (plan in ('free','pro')),
  status text not null default 'active',
  trial_ends_at timestamptz,
  stripe_customer_id text unique, stripe_subscription_id text unique,
  current_period_end timestamptz, livemode boolean not null default false,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table if not exists billing_events (
  id text primary key, type text not null, workspace_id uuid references workspaces(id), received_at timestamptz not null default now()
);
-- credits: one-time packs, our own ledger. delta > 0 is a purchase, < 0 a use. One row per (reason, ref) so a replayed webhook credits once.
create table if not exists credit_ledger (
  id uuid primary key default uuidv7(), workspace_id uuid not null references workspaces(id),
  delta integer not null, reason text not null, ref text not null, expires_at timestamptz,
  created_at timestamptz not null default now(), unique (reason, ref)
);
create index if not exists credit_ledger_ws on credit_ledger(workspace_id, created_at);
-- per-workspace settings (profile, lead types, filters): replaces tenants/<slug>.json for a self-serve workspace
create table if not exists workspace_settings (
  workspace_id uuid not null references workspaces(id), key text not null, value jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(), primary key (workspace_id, key)
);
-- the customer's own model key: AES-256-GCM sealed by the server (EAGLE_SECRETS_KEY), never returned, only its last 4
create table if not exists workspace_secrets (
  workspace_id uuid not null references workspaces(id), name text not null, provider text not null,
  ciphertext bytea not null, iv bytea not null, tag bytea not null, last4 text not null,
  created_at timestamptz not null default now(), primary key (workspace_id, name)
);
do $$ declare t text; begin foreach t in array array['workspace_billing','billing_events','credit_ledger','workspace_settings','workspace_secrets'] loop
  execute format('alter table %I enable row level security', t);
  execute format('create policy owner_all on %I to eagleeye_owner using (true) with check (true)', t);
  execute format('alter table %I force row level security', t);
end loop; end $$;
create policy ws_isolation on workspace_billing to eagle_app using (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);
create policy ws_isolation on credit_ledger to eagle_app using (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);
create policy ws_isolation on workspace_settings to eagle_app using (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid) with check (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);
create policy ws_isolation on workspace_secrets to eagle_app using (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid) with check (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);
-- billing_events: server only (no policy for eagle_app = no rows)
grant select on workspace_billing, credit_ledger to eagle_app;
grant select, insert, update on workspace_settings to eagle_app;
grant select, insert, update, delete on workspace_secrets to eagle_app;

-- the shared public feed: one row per public posting, fetched once for every workspace (no tenant data, no policy for eagle_app: the matcher reads it as the worker)
create table if not exists public_postings (
  id uuid primary key default uuidv7(), source text not null, external_id text not null, kind text not null check (kind in ('job','startup')),
  company text not null, title text not null, url text not null, location text, remote boolean, salary text, description text,
  tags text[] not null default '{}', posted_at timestamptz not null, fetched_at timestamptz not null default now(),
  unique (source, external_id)
);
create index if not exists public_postings_recent on public_postings(kind, posted_at desc);
alter table public_postings enable row level security;
create policy owner_all on public_postings to eagleeye_owner using (true) with check (true);
alter table public_postings force row level security;

-- plan helpers, owner-defined, narrow: the request path calls these as eagle_app instead of running as the owner role
create or replace function ee_workspace_id(p_slug text) returns uuid language sql stable security definer set search_path = public, pg_temp as
  $$ select id from workspaces where slug = p_slug and deleted_at is null $$;
create or replace function ee_workspace_slug(p_id uuid) returns text language sql stable security definer set search_path = public, pg_temp as
  $$ select slug from workspaces where id = p_id $$;
create or replace function ee_member_role(p_ws uuid, p_email text) returns text language sql stable security definer set search_path = public, pg_temp as
  $$ select role from workspace_members where workspace_id = p_ws and lower(email) = lower(p_email) and deleted_at is null limit 1 $$;
create or replace function ee_member_workspaces(p_email text) returns table(slug text, name text) language sql stable security definer set search_path = public, pg_temp as
  $$ select w.slug, w.name from workspace_members m join workspaces w on w.id = m.workspace_id
     where lower(m.email) = lower(p_email) and m.deleted_at is null and w.deleted_at is null order by m.created_at, w.slug $$;
create or replace function ee_resolve_key(p_sha bytea) returns table(id uuid, workspace_id uuid, name text, actor_kind text, scopes text[]) language sql security definer set search_path = public, pg_temp as
  $$ update api_keys k set last_used_at = now() where k.token_sha256 = p_sha and k.revoked_at is null and k.expires_at > now()
     returning k.id, k.workspace_id, k.name, k.actor_kind, k.scopes $$;
create or replace function ee_set_plan(p_ws uuid, p_plan text, p_status text, p_customer text, p_sub text, p_period_end timestamptz, p_live boolean)
  returns void language sql security definer set search_path = public, pg_temp as
  $$ insert into workspace_billing (workspace_id, plan, status, stripe_customer_id, stripe_subscription_id, current_period_end, livemode)
     values (p_ws, p_plan, p_status, p_customer, p_sub, p_period_end, p_live)
     on conflict (workspace_id) do update set plan = excluded.plan, status = excluded.status,
       stripe_customer_id = coalesce(excluded.stripe_customer_id, workspace_billing.stripe_customer_id),
       stripe_subscription_id = coalesce(excluded.stripe_subscription_id, workspace_billing.stripe_subscription_id),
       current_period_end = excluded.current_period_end, livemode = excluded.livemode, updated_at = now() $$;
create or replace function ee_credit(p_ws uuid, p_delta integer, p_reason text, p_ref text, p_expires timestamptz default null)
  returns boolean language plpgsql security definer set search_path = public, pg_temp as
  $$ begin
       insert into credit_ledger (workspace_id, delta, reason, ref, expires_at) values (p_ws, p_delta, p_reason, p_ref, p_expires) on conflict (reason, ref) do nothing;
       return found;
     end $$;
create or replace function ee_billing_event(p_id text, p_type text, p_ws uuid) returns boolean language plpgsql security definer set search_path = public, pg_temp as
  $$ begin insert into billing_events (id, type, workspace_id) values (p_id, p_type, p_ws) on conflict (id) do nothing; return found; end $$;
create or replace function ee_set_customer(p_ws uuid, p_customer text) returns void language sql security definer set search_path = public, pg_temp as
  $$ update workspace_billing set stripe_customer_id = p_customer, updated_at = now() where workspace_id = p_ws $$;
create or replace function ee_workspace_by_customer(p_customer text) returns uuid language sql stable security definer set search_path = public, pg_temp as
  $$ select workspace_id from workspace_billing where stripe_customer_id = p_customer $$;

-- a sign-in becomes a workspace: idempotent per email. The 14-day Pro trial starts here (no card); the three lead types are created in the workspace.
create or replace function ee_provision_workspace(p_email text, p_name text) returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare ws uuid; s text; base text;
begin
  select m.workspace_id into ws from workspace_members m join workspaces w on w.id = m.workspace_id
    where lower(m.email) = lower(p_email) and m.deleted_at is null and w.deleted_at is null order by m.created_at limit 1;
  if ws is not null then return ws; end if;
  base := coalesce(nullif(regexp_replace(lower(split_part(p_email, '@', 1)), '[^a-z0-9]+', '-', 'g'), ''), 'ws');
  s := left(base, 24) || '-' || substr(md5(random()::text || clock_timestamp()::text), 1, 6);
  insert into workspaces (slug, name) values (s, coalesce(nullif(p_name, ''), split_part(p_email, '@', 1)) || '''s workspace') returning id into ws;
  insert into workspace_members (workspace_id, email, name, role) values (ws, lower(p_email), coalesce(nullif(p_name, ''), p_email), 'owner');
  insert into workspace_billing (workspace_id, plan, status, trial_ends_at) values (ws, 'pro', 'trialing', now() + interval '14 days');
  insert into lead_sources (workspace_id, key, label, icon, version, extension_table) values
    (ws, 'cold_apps', 'Jobs', 'briefcase', '1.0.0', 'job_posts'),
    (ws, 'founder', 'Startups hiring', 'rocket', '1.0.0', 'job_posts'),
    (ws, 'upwork', 'Upwork alerts', 'upwork', '1.0.0', 'upwork_jobs');
  insert into workspace_settings (workspace_id, key, value) values (ws, 'onboarding', '{"done": false}'::jsonb);
  return ws;
end $$;
revoke all on function ee_workspace_id(text), ee_workspace_slug(uuid), ee_member_role(uuid, text), ee_member_workspaces(text), ee_resolve_key(bytea), ee_set_plan(uuid,text,text,text,text,timestamptz,boolean),
  ee_credit(uuid,integer,text,text,timestamptz), ee_billing_event(text,text,uuid), ee_workspace_by_customer(text), ee_set_customer(uuid,text), ee_provision_workspace(text,text) from public;
grant execute on function ee_workspace_id(text), ee_workspace_slug(uuid), ee_member_role(uuid, text), ee_member_workspaces(text), ee_resolve_key(bytea), ee_set_plan(uuid,text,text,text,text,timestamptz,boolean),
  ee_credit(uuid,integer,text,text,timestamptz), ee_billing_event(text,text,uuid), ee_workspace_by_customer(text), ee_set_customer(uuid,text), ee_provision_workspace(text,text) to eagle_app, eagleeye_owner;
-- the owner's workspace is on Pro with no trial end (the owner's own deployment)
insert into workspace_billing (workspace_id, plan, status) select id, 'pro', 'owner' from workspaces where deleted_at is null on conflict do nothing;
