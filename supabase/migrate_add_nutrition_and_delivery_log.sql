-- Daily nutrition/hydration check-ins and a delivery log shared by every
-- notification the app sends (push and text).

-- Opt-in confirmation text: null until the "you're signed up" text has gone out.
alter table public.sms_settings add column if not exists confirmation_sent_at timestamptz;

create table if not exists public.nutrition_settings (
  user_id uuid primary key references auth.users (id) on delete cascade,
  enabled boolean not null default false,
  calories integer not null default 3000,
  protein integer not null default 180,
  carbs integer,
  fat integer,
  water_oz integer not null default 100,
  wake_time time not null default '08:30',
  bed_time time not null default '00:30',
  timezone text not null default 'America/New_York',
  -- Which check-ins have gone out for which day (a day runs 4am to 4am).
  sent_day date,
  sent_ids text[] not null default '{}',
  updated_at timestamptz not null default now()
);

alter table public.nutrition_settings enable row level security;

drop policy if exists "nutrition_settings_own" on public.nutrition_settings;
create policy "nutrition_settings_own" on public.nutrition_settings
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- One row per delivery attempt, written by the server only.
create table if not exists public.notification_log (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null,
  channel text not null check (channel in ('push', 'sms', 'none')),
  status text not null check (status in ('sent', 'failed', 'skipped')),
  detail text,
  created_at timestamptz not null default now()
);

create index if not exists notification_log_user_created_idx
  on public.notification_log (user_id, created_at desc);

alter table public.notification_log enable row level security;

drop policy if exists "notification_log_read_own" on public.notification_log;
create policy "notification_log_read_own" on public.notification_log
  for select to authenticated
  using ((select auth.uid()) = user_id);
