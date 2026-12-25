-- Migration: connected apps (KENSO reads a user's training, with their OK).
-- connected_app_codes: a one-time code, made when the user taps Allow and
--   traded once by the other app for its key. Lives for a few minutes.
-- connected_apps: one row per user and app. Only a hash of the key is kept,
--   so nobody can read a working key from the database.
-- Both carry the split the user picked while linking, the one they run now.
-- Written and read by the service role only (api/_handlers): no policies, and
-- no grants for the browser roles.
-- Safe to run multiple times (idempotent).

create table if not exists public.connected_app_codes (
  code_hash text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  app text not null check (app in ('kenso')),
  code_challenge text not null,
  split_id uuid references public.splits(id) on delete set null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_connected_app_codes_user_id
  on public.connected_app_codes (user_id);

create table if not exists public.connected_apps (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  app text not null check (app in ('kenso')),
  token_hash text not null unique,
  split_id uuid references public.splits(id) on delete set null,
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  unique (user_id, app)
);

create index if not exists idx_connected_app_codes_split_id
  on public.connected_app_codes (split_id);
create index if not exists idx_connected_apps_split_id
  on public.connected_apps (split_id);

alter table public.connected_app_codes enable row level security;
alter table public.connected_apps enable row level security;

revoke all on public.connected_app_codes from anon, authenticated;
revoke all on public.connected_apps from anon, authenticated;
