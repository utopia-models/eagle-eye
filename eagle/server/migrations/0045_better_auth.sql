-- BETTER AUTH (UTO-10228): sign-in for the people in workspace_members. Better Auth's four tables, prefixed ba_ so they cannot collide
-- with the domain tables. Admin-path only: eagle_app (the per-workspace role) never reads them; auth.ts reaches them as the owner role.
-- Rollback: drop table ba_session, ba_account, ba_verification, ba_user;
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
