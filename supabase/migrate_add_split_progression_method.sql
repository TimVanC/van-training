-- Migration: each split chooses how it progresses.
-- 'van'    = the app's own method (heaviest set first, climb one set at a time,
--            add reps on a plateau, deload after three backward sessions).
-- 'double' = double progression (add weight once every set hits the top of the range).
-- 'linear' = add weight every session the range is met.
-- 'log'    = just log; no targets.
-- Existing splits keep 'van', so nobody's plans change.
-- Safe to run multiple times (idempotent).

alter table public.splits
  add column if not exists progression_method text not null default 'van';

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'splits_progression_method_check'
  ) then
    alter table public.splits
      add constraint splits_progression_method_check
      check (progression_method in ('van', 'double', 'linear', 'log'));
  end if;
end
$$;

-- Writes go through the existing splits_update_own policy (owner only).
