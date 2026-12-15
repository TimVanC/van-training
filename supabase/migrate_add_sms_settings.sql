-- Text message (SMS) reminder opt-in. One row per user who has saved a phone
-- number; `consented_at` records when they ticked the consent box, and is
-- cleared when they opt out. Nothing is ever sent to a row without consent.

create table if not exists public.sms_settings (
  user_id uuid primary key references auth.users (id) on delete cascade,
  phone text not null,
  enabled boolean not null default false,
  consented_at timestamptz,
  updated_at timestamptz not null default now()
);

alter table public.sms_settings enable row level security;

drop policy if exists "sms_settings_own" on public.sms_settings;
create policy "sms_settings_own" on public.sms_settings
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
