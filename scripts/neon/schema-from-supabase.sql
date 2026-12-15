-- Live schema snapshot of Supabase project vrjoxodtndutxmhitwvv (public schema), taken 2026-12-15 via read-only catalog queries.
-- Not a pg_dump (no pg_dump/DB password available locally). Grants are not included: Supabase grants all
-- tables to anon/authenticated/service_role by default and RLS does the real gating.
--
-- PLACEHOLDER: __ADMIN_EMAIL__ stands for the owner's admin email (the same address hardcoded as the admin
-- in the app code). Substitute it before running any of this.
--
-- Extensions installed: pg_cron 1.6.4, pg_net 0.20.0, pg_stat_statements 1.11, pgcrypto 1.3, plpgsql 1.0,
--                       supabase_vault 0.3.1 (no secrets stored), uuid-ossp 1.1
-- Cron job: van_training_reminders, '*/10 * * * *':
--   select net.http_post(url := 'https://van-training.vercel.app/api/sendReminders',
--     headers := '{"Content-Type": "application/json", "Authorization": "Bearer <CRON_SECRET>"}'::jsonb,
--     body := '{}'::jsonb, timeout_milliseconds := 20000);
-- Storage buckets: none. Edge functions: none. Triggers: none. Custom types: none.

-- TABLES

CREATE TABLE public.ai_usage (
  user_id uuid NOT NULL,
  bucket text NOT NULL,
  count integer DEFAULT 0 NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.cardio_sessions (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  user_id uuid NOT NULL,
  type text NOT NULL,
  distance numeric NOT NULL,
  duration integer NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.exercise_swaps (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  user_id uuid NOT NULL,
  original_exercise_id uuid,
  substitute_exercise_id uuid,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  base_exercise_name text NOT NULL,
  swap_exercise_name text NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  is_global boolean DEFAULT false NOT NULL
);

CREATE TABLE public.exercises (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  name text NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  is_archived boolean DEFAULT false NOT NULL,
  input_mode text DEFAULT 'weight'::text NOT NULL,
  is_sled boolean DEFAULT false NOT NULL,
  supports_assisted boolean DEFAULT false NOT NULL
);

CREATE TABLE public.garmin_activities (
  activity_id bigint NOT NULL,
  start_time_local timestamp without time zone,
  activity_type text,
  activity_name text,
  duration_s numeric,
  distance_m numeric,
  avg_hr integer,
  max_hr integer,
  calories numeric,
  aerobic_te numeric,
  anaerobic_te numeric,
  payload jsonb,
  fetched_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.garmin_daily_raw (
  calendar_date date NOT NULL,
  dataset text NOT NULL,
  payload jsonb,
  fetched_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.garmin_sync_runs (
  id bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
  started_at timestamp with time zone DEFAULT now() NOT NULL,
  finished_at timestamp with time zone,
  range_start date,
  range_end date,
  dataset text NOT NULL,
  status text DEFAULT 'running'::text NOT NULL,
  error text
);

CREATE TABLE public.historical_lift_sets (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  user_id uuid NOT NULL,
  split_name text NOT NULL,
  split_abbr text NOT NULL,
  day_name text NOT NULL,
  session_key text NOT NULL,
  session_index integer NOT NULL,
  date date NOT NULL,
  date_estimated boolean DEFAULT true NOT NULL,
  exercise_name text NOT NULL,
  set_number integer NOT NULL,
  weight numeric NOT NULL,
  reps integer NOT NULL,
  target_reps integer,
  is_drop_set boolean DEFAULT false NOT NULL,
  raw_cell text,
  notes text,
  excluded_reason text,
  created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.lift_sets (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  session_id uuid NOT NULL,
  exercise_id uuid,
  weight numeric NOT NULL,
  reps integer NOT NULL,
  rir numeric DEFAULT 0 NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  exercise_name text,
  volume numeric GENERATED ALWAYS AS ((weight * (reps)::numeric)) STORED,
  plate_data jsonb,
  set_number integer
);

CREATE TABLE public.notification_log (
  id bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
  user_id uuid NOT NULL,
  kind text NOT NULL,
  channel text NOT NULL,
  status text NOT NULL,
  detail text,
  created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.notification_settings (
  user_id uuid NOT NULL,
  enabled boolean DEFAULT false NOT NULL,
  morning_enabled boolean DEFAULT true NOT NULL,
  morning_time time without time zone DEFAULT '08:00:00'::time without time zone NOT NULL,
  evening_enabled boolean DEFAULT true NOT NULL,
  evening_time time without time zone DEFAULT '18:00:00'::time without time zone NOT NULL,
  days smallint[] DEFAULT '{0,1,2,3,4,5,6}'::smallint[] NOT NULL,
  timezone text DEFAULT 'America/New_York'::text NOT NULL,
  last_morning_sent_on date,
  last_evening_sent_on date,
  updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.nutrition_settings (
  user_id uuid NOT NULL,
  enabled boolean DEFAULT false NOT NULL,
  calories integer DEFAULT 3000 NOT NULL,
  protein integer DEFAULT 180 NOT NULL,
  carbs integer,
  fat integer,
  water_oz integer DEFAULT 100 NOT NULL,
  wake_time time without time zone DEFAULT '08:30:00'::time without time zone NOT NULL,
  bed_time time without time zone DEFAULT '00:30:00'::time without time zone NOT NULL,
  timezone text DEFAULT 'America/New_York'::text NOT NULL,
  sent_day date,
  sent_ids text[] DEFAULT '{}'::text[] NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.profiles (
  id uuid NOT NULL,
  email text NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.push_subscriptions (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  user_id uuid NOT NULL,
  endpoint text NOT NULL,
  p256dh text NOT NULL,
  auth text NOT NULL,
  user_agent text,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  last_seen_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.roi_advertisers (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  name text NOT NULL,
  domains text[] DEFAULT '{}'::text[] NOT NULL,
  tracking_urls text[] DEFAULT '{}'::text[] NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  broadstreet_advertiser_id integer
);

CREATE TABLE public.roi_allowed_emails (
  email text NOT NULL,
  added_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.roi_broadstreet_placements (
  zone_id integer NOT NULL,
  advertiser_id integer NOT NULL,
  advertiser_name text NOT NULL,
  campaign_id integer NOT NULL,
  campaign_name text,
  advertisement_id integer NOT NULL,
  destination text,
  start_date date NOT NULL,
  end_date date,
  synced_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.roi_report_jobs (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  created_by text,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  status text DEFAULT 'queued'::text NOT NULL,
  request jsonb NOT NULL,
  advertiser_domains jsonb DEFAULT '[]'::jsonb NOT NULL,
  campaigns jsonb,
  cursor integer DEFAULT 0 NOT NULL,
  rows jsonb DEFAULT '[]'::jsonb NOT NULL,
  resolution_log jsonb DEFAULT '[]'::jsonb NOT NULL,
  progress integer DEFAULT 0 NOT NULL,
  message text DEFAULT ''::text NOT NULL,
  error text,
  report_id uuid,
  lease_until timestamp with time zone,
  total integer,
  broadstreet_advertiser_id integer,
  report_ids jsonb DEFAULT '[]'::jsonb NOT NULL
);

CREATE TABLE public.roi_reports (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  name text NOT NULL,
  advertiser text NOT NULL,
  report_type text NOT NULL,
  start_date date NOT NULL,
  end_date date NOT NULL,
  metrics jsonb DEFAULT '{}'::jsonb NOT NULL,
  data jsonb DEFAULT '{}'::jsonb NOT NULL,
  created_by text,
  created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.roi_url_cache (
  url_hash text NOT NULL,
  original_url text NOT NULL,
  resolved_url text,
  normalized_domain text,
  resolution_status text DEFAULT 'pending'::text NOT NULL,
  resolved_at timestamp with time zone
);

CREATE TABLE public.sessions (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  user_id uuid NOT NULL,
  workout_id uuid NOT NULL,
  date timestamp with time zone NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  started_at timestamp with time zone DEFAULT now(),
  completed_at timestamp with time zone,
  notes text
);

CREATE TABLE public.sms_settings (
  user_id uuid NOT NULL,
  phone text NOT NULL,
  enabled boolean DEFAULT false NOT NULL,
  consented_at timestamp with time zone,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  confirmation_sent_at timestamp with time zone
);

CREATE TABLE public.splits (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  user_id uuid NOT NULL,
  name text NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  is_preferred boolean DEFAULT false NOT NULL,
  progression_method text DEFAULT 'van'::text NOT NULL
);

CREATE TABLE public.workout_checkins (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  user_id uuid NOT NULL,
  session_date date DEFAULT CURRENT_DATE NOT NULL,
  split_name text,
  day_name text,
  feel smallint,
  effort smallint,
  sleep smallint,
  soreness smallint,
  diet_quality smallint,
  took_preworkout boolean,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  preworkout_type text
);

CREATE TABLE public.workout_exercises (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  workout_id uuid NOT NULL,
  exercise_id uuid NOT NULL,
  sets integer NOT NULL,
  rep_range text NOT NULL,
  order_index integer NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  input_mode text
);

CREATE TABLE public.workouts (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  split_id uuid NOT NULL,
  name text NOT NULL,
  order_index integer NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL
);

-- CONSTRAINTS (PK, unique, check, then foreign keys)

ALTER TABLE public.ai_usage ADD CONSTRAINT ai_usage_pkey PRIMARY KEY (user_id, bucket);
ALTER TABLE public.cardio_sessions ADD CONSTRAINT cardio_sessions_pkey PRIMARY KEY (id);
ALTER TABLE public.exercise_swaps ADD CONSTRAINT exercise_swaps_pkey PRIMARY KEY (id);
ALTER TABLE public.exercises ADD CONSTRAINT exercises_pkey PRIMARY KEY (id);
ALTER TABLE public.garmin_activities ADD CONSTRAINT garmin_activities_pkey PRIMARY KEY (activity_id);
ALTER TABLE public.garmin_daily_raw ADD CONSTRAINT garmin_daily_raw_pkey PRIMARY KEY (calendar_date, dataset);
ALTER TABLE public.garmin_sync_runs ADD CONSTRAINT garmin_sync_runs_pkey PRIMARY KEY (id);
ALTER TABLE public.historical_lift_sets ADD CONSTRAINT historical_lift_sets_pkey PRIMARY KEY (id);
ALTER TABLE public.lift_sets ADD CONSTRAINT lift_sets_pkey PRIMARY KEY (id);
ALTER TABLE public.notification_log ADD CONSTRAINT notification_log_pkey PRIMARY KEY (id);
ALTER TABLE public.notification_settings ADD CONSTRAINT notification_settings_pkey PRIMARY KEY (user_id);
ALTER TABLE public.nutrition_settings ADD CONSTRAINT nutrition_settings_pkey PRIMARY KEY (user_id);
ALTER TABLE public.profiles ADD CONSTRAINT profiles_pkey PRIMARY KEY (id);
ALTER TABLE public.push_subscriptions ADD CONSTRAINT push_subscriptions_pkey PRIMARY KEY (id);
ALTER TABLE public.roi_advertisers ADD CONSTRAINT roi_advertisers_pkey PRIMARY KEY (id);
ALTER TABLE public.roi_allowed_emails ADD CONSTRAINT roi_allowed_emails_pkey PRIMARY KEY (email);
ALTER TABLE public.roi_broadstreet_placements ADD CONSTRAINT roi_broadstreet_placements_pkey PRIMARY KEY (campaign_id, advertisement_id, zone_id);
ALTER TABLE public.roi_report_jobs ADD CONSTRAINT roi_report_jobs_pkey PRIMARY KEY (id);
ALTER TABLE public.roi_reports ADD CONSTRAINT roi_reports_pkey PRIMARY KEY (id);
ALTER TABLE public.roi_url_cache ADD CONSTRAINT roi_url_cache_pkey PRIMARY KEY (url_hash);
ALTER TABLE public.sessions ADD CONSTRAINT sessions_pkey PRIMARY KEY (id);
ALTER TABLE public.sms_settings ADD CONSTRAINT sms_settings_pkey PRIMARY KEY (user_id);
ALTER TABLE public.splits ADD CONSTRAINT splits_pkey PRIMARY KEY (id);
ALTER TABLE public.workout_checkins ADD CONSTRAINT workout_checkins_pkey PRIMARY KEY (id);
ALTER TABLE public.workout_exercises ADD CONSTRAINT workout_exercises_pkey PRIMARY KEY (id);
ALTER TABLE public.workouts ADD CONSTRAINT workouts_pkey PRIMARY KEY (id);
ALTER TABLE public.exercises ADD CONSTRAINT exercises_name_key UNIQUE (name);
ALTER TABLE public.profiles ADD CONSTRAINT profiles_email_key UNIQUE (email);
ALTER TABLE public.push_subscriptions ADD CONSTRAINT push_subscriptions_endpoint_key UNIQUE (endpoint);
ALTER TABLE public.roi_advertisers ADD CONSTRAINT roi_advertisers_name_key UNIQUE (name);
ALTER TABLE public.cardio_sessions ADD CONSTRAINT cardio_sessions_distance_check CHECK ((distance > (0)::numeric));
ALTER TABLE public.cardio_sessions ADD CONSTRAINT cardio_sessions_duration_check CHECK ((duration > 0));
ALTER TABLE public.cardio_sessions ADD CONSTRAINT cardio_sessions_type_check CHECK ((type = ANY (ARRAY['Run'::text, 'Bike'::text, 'Swim'::text])));
ALTER TABLE public.exercise_swaps ADD CONSTRAINT exercise_swaps_check CHECK ((original_exercise_id <> substitute_exercise_id));
ALTER TABLE public.exercises ADD CONSTRAINT exercises_input_mode_check CHECK ((input_mode = ANY (ARRAY['weight'::text, 'plates'::text])));
ALTER TABLE public.garmin_sync_runs ADD CONSTRAINT garmin_sync_runs_status_check CHECK ((status = ANY (ARRAY['running'::text, 'success'::text, 'empty'::text, 'error'::text, 'skipped'::text])));
ALTER TABLE public.historical_lift_sets ADD CONSTRAINT historical_lift_sets_reps_check CHECK ((reps > 0));
ALTER TABLE public.lift_sets ADD CONSTRAINT lift_sets_reps_check CHECK ((reps > 0));
ALTER TABLE public.lift_sets ADD CONSTRAINT lift_sets_rir_check CHECK ((rir >= (0)::numeric));
ALTER TABLE public.notification_log ADD CONSTRAINT notification_log_channel_check CHECK ((channel = ANY (ARRAY['push'::text, 'sms'::text, 'none'::text])));
ALTER TABLE public.notification_log ADD CONSTRAINT notification_log_status_check CHECK ((status = ANY (ARRAY['sent'::text, 'failed'::text, 'skipped'::text])));
ALTER TABLE public.roi_report_jobs ADD CONSTRAINT roi_report_jobs_status_check CHECK ((status = ANY (ARRAY['queued'::text, 'running'::text, 'done'::text, 'error'::text, 'cancelled'::text])));
ALTER TABLE public.splits ADD CONSTRAINT splits_progression_method_check CHECK ((progression_method = ANY (ARRAY['van'::text, 'double'::text, 'linear'::text, 'log'::text])));
ALTER TABLE public.workout_checkins ADD CONSTRAINT workout_checkins_diet_quality_check CHECK (((diet_quality >= 1) AND (diet_quality <= 10)));
ALTER TABLE public.workout_checkins ADD CONSTRAINT workout_checkins_effort_check CHECK (((effort >= 1) AND (effort <= 10)));
ALTER TABLE public.workout_checkins ADD CONSTRAINT workout_checkins_feel_check CHECK (((feel >= 1) AND (feel <= 10)));
ALTER TABLE public.workout_checkins ADD CONSTRAINT workout_checkins_preworkout_type_check CHECK ((preworkout_type = ANY (ARRAY['preworkout'::text, 'energy_drink'::text, 'coffee'::text, 'other'::text])));
ALTER TABLE public.workout_checkins ADD CONSTRAINT workout_checkins_sleep_check CHECK (((sleep >= 1) AND (sleep <= 10)));
ALTER TABLE public.workout_checkins ADD CONSTRAINT workout_checkins_soreness_check CHECK (((soreness >= 1) AND (soreness <= 10)));
ALTER TABLE public.workout_exercises ADD CONSTRAINT workout_exercises_input_mode_check CHECK (((input_mode IS NULL) OR (input_mode = ANY (ARRAY['weight'::text, 'plates'::text]))));
ALTER TABLE public.workout_exercises ADD CONSTRAINT workout_exercises_sets_check CHECK ((sets > 0));
ALTER TABLE public.ai_usage ADD CONSTRAINT ai_usage_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public.cardio_sessions ADD CONSTRAINT cardio_sessions_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public.exercise_swaps ADD CONSTRAINT exercise_swaps_original_exercise_id_fkey FOREIGN KEY (original_exercise_id) REFERENCES exercises(id) ON DELETE CASCADE;
ALTER TABLE public.exercise_swaps ADD CONSTRAINT exercise_swaps_substitute_exercise_id_fkey FOREIGN KEY (substitute_exercise_id) REFERENCES exercises(id) ON DELETE CASCADE;
ALTER TABLE public.exercise_swaps ADD CONSTRAINT exercise_swaps_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public.historical_lift_sets ADD CONSTRAINT historical_lift_sets_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public.lift_sets ADD CONSTRAINT lift_sets_exercise_id_fkey FOREIGN KEY (exercise_id) REFERENCES exercises(id) ON DELETE SET NULL;
ALTER TABLE public.lift_sets ADD CONSTRAINT lift_sets_session_id_fkey FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE;
ALTER TABLE public.notification_log ADD CONSTRAINT notification_log_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public.notification_settings ADD CONSTRAINT notification_settings_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public.nutrition_settings ADD CONSTRAINT nutrition_settings_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public.profiles ADD CONSTRAINT profiles_id_fkey FOREIGN KEY (id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public.push_subscriptions ADD CONSTRAINT push_subscriptions_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public.sessions ADD CONSTRAINT sessions_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public.sessions ADD CONSTRAINT sessions_workout_id_fkey FOREIGN KEY (workout_id) REFERENCES workouts(id) ON DELETE RESTRICT;
ALTER TABLE public.sms_settings ADD CONSTRAINT sms_settings_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public.splits ADD CONSTRAINT splits_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public.workout_checkins ADD CONSTRAINT workout_checkins_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public.workout_exercises ADD CONSTRAINT workout_exercises_exercise_id_fkey FOREIGN KEY (exercise_id) REFERENCES exercises(id) ON DELETE RESTRICT;
ALTER TABLE public.workout_exercises ADD CONSTRAINT workout_exercises_workout_id_fkey FOREIGN KEY (workout_id) REFERENCES workouts(id) ON DELETE CASCADE;
ALTER TABLE public.workouts ADD CONSTRAINT workouts_split_id_fkey FOREIGN KEY (split_id) REFERENCES splits(id) ON DELETE CASCADE;

-- INDEXES

CREATE INDEX idx_cardio_sessions_user_id ON public.cardio_sessions USING btree (user_id);
CREATE INDEX idx_cardio_sessions_created_at ON public.cardio_sessions USING btree (created_at DESC);
CREATE INDEX idx_cardio_sessions_user_type ON public.cardio_sessions USING btree (user_id, type);
CREATE INDEX idx_exercise_swaps_substitute_exercise_id ON public.exercise_swaps USING btree (substitute_exercise_id);
CREATE INDEX idx_exercise_swaps_user_base_name ON public.exercise_swaps USING btree (user_id, base_exercise_name);
CREATE INDEX idx_exercise_swaps_user_id ON public.exercise_swaps USING btree (user_id);
CREATE INDEX idx_exercise_swaps_original_exercise_id ON public.exercise_swaps USING btree (original_exercise_id);
CREATE INDEX idx_exercise_swaps_global_base ON public.exercise_swaps USING btree (base_exercise_name) WHERE (is_global = true);
CREATE UNIQUE INDEX idx_exercise_swaps_user_base_swap_unique_ci ON public.exercise_swaps USING btree (user_id, lower(base_exercise_name), lower(swap_exercise_name)) WHERE ((base_exercise_name IS NOT NULL) AND (swap_exercise_name IS NOT NULL));
CREATE INDEX idx_exercises_name ON public.exercises USING btree (name);
CREATE INDEX garmin_activities_start_time_local_idx ON public.garmin_activities USING btree (start_time_local DESC);
CREATE INDEX garmin_daily_raw_dataset_date_idx ON public.garmin_daily_raw USING btree (dataset, calendar_date DESC);
CREATE INDEX garmin_sync_runs_dataset_started_idx ON public.garmin_sync_runs USING btree (dataset, started_at DESC);
CREATE UNIQUE INDEX idx_historical_lift_sets_unique_set ON public.historical_lift_sets USING btree (user_id, session_key, exercise_name, set_number);
CREATE INDEX idx_historical_lift_sets_user_date ON public.historical_lift_sets USING btree (user_id, date);
CREATE INDEX idx_historical_lift_sets_user_id ON public.historical_lift_sets USING btree (user_id);
CREATE INDEX idx_lift_sets_session_id ON public.lift_sets USING btree (session_id);
CREATE INDEX idx_lift_sets_exercise_id ON public.lift_sets USING btree (exercise_id);
CREATE INDEX notification_log_user_created_idx ON public.notification_log USING btree (user_id, created_at DESC);
CREATE INDEX push_subscriptions_user_idx ON public.push_subscriptions USING btree (user_id);
CREATE INDEX roi_broadstreet_placements_zone_idx ON public.roi_broadstreet_placements USING btree (zone_id, start_date, end_date);
CREATE INDEX roi_report_jobs_status_idx ON public.roi_report_jobs USING btree (status, created_at DESC);
CREATE INDEX idx_sessions_user_date ON public.sessions USING btree (user_id, date DESC);
CREATE INDEX idx_sessions_workout_id ON public.sessions USING btree (workout_id);
CREATE INDEX idx_sessions_user_id ON public.sessions USING btree (user_id);
CREATE UNIQUE INDEX idx_splits_user_preferred ON public.splits USING btree (user_id) WHERE is_preferred;
CREATE INDEX idx_splits_user_id ON public.splits USING btree (user_id);
CREATE UNIQUE INDEX idx_splits_user_name_unique ON public.splits USING btree (user_id, name);
CREATE INDEX workout_checkins_user_id_session_date_idx ON public.workout_checkins USING btree (user_id, session_date DESC);
CREATE INDEX idx_workout_exercises_exercise_id ON public.workout_exercises USING btree (exercise_id);
CREATE UNIQUE INDEX idx_workout_exercises_workout_order_unique ON public.workout_exercises USING btree (workout_id, order_index);
CREATE INDEX idx_workout_exercises_workout_id ON public.workout_exercises USING btree (workout_id);
CREATE UNIQUE INDEX idx_workouts_split_order_unique ON public.workouts USING btree (split_id, order_index);
CREATE INDEX idx_workouts_split_id ON public.workouts USING btree (split_id);

-- VIEWS (garmin_daily first, because training_recovery reads it)
-- NOTE: training_recovery hard-codes the owner's Supabase user id. It must be re-pointed on Neon.

CREATE VIEW public.garmin_daily WITH (security_invoker=true) AS
 WITH ds AS (
         SELECT garmin_daily_raw.calendar_date,
            garmin_daily_raw.payload
           FROM garmin_daily_raw
          WHERE garmin_daily_raw.dataset = 'daily_summaries'::text AND garmin_daily_raw.payload IS NOT NULL AND garmin_daily_raw.payload <> 'null'::jsonb
        ), sl AS (
         SELECT garmin_daily_raw.calendar_date,
            garmin_daily_raw.payload
           FROM garmin_daily_raw
          WHERE garmin_daily_raw.dataset = 'sleep'::text AND garmin_daily_raw.payload IS NOT NULL AND garmin_daily_raw.payload <> 'null'::jsonb
        ), sls AS (
         SELECT garmin_daily_raw.calendar_date,
            garmin_daily_raw.payload
           FROM garmin_daily_raw
          WHERE garmin_daily_raw.dataset = 'sleep_summaries'::text AND garmin_daily_raw.payload IS NOT NULL AND garmin_daily_raw.payload <> 'null'::jsonb
        ), slp AS (
         SELECT COALESCE(sl.calendar_date, sls.calendar_date) AS calendar_date,
            COALESCE(sl.payload, sls.payload) AS payload
           FROM sl
             FULL JOIN sls ON sls.calendar_date = sl.calendar_date
        ), hs AS (
         SELECT garmin_daily_raw.calendar_date,
            garmin_daily_raw.payload
           FROM garmin_daily_raw
          WHERE garmin_daily_raw.dataset = 'hrv_summaries'::text AND garmin_daily_raw.payload IS NOT NULL AND garmin_daily_raw.payload <> 'null'::jsonb
        ), hd AS (
         SELECT garmin_daily_raw.calendar_date,
            garmin_daily_raw.payload -> 'hrvSummary'::text AS payload
           FROM garmin_daily_raw
          WHERE garmin_daily_raw.dataset = 'hrv'::text AND garmin_daily_raw.payload IS NOT NULL AND garmin_daily_raw.payload <> 'null'::jsonb
        ), hrv AS (
         SELECT COALESCE(hs.calendar_date, hd.calendar_date) AS calendar_date,
            COALESCE(hs.payload, hd.payload) AS payload
           FROM hs
             FULL JOIN hd ON hd.calendar_date = hs.calendar_date
        ), bb AS (
         SELECT garmin_daily_raw.calendar_date,
            garmin_daily_raw.payload
           FROM garmin_daily_raw
          WHERE garmin_daily_raw.dataset = 'body_battery'::text AND garmin_daily_raw.payload IS NOT NULL AND garmin_daily_raw.payload <> 'null'::jsonb
        ), st AS (
         SELECT garmin_daily_raw.calendar_date,
            garmin_daily_raw.payload
           FROM garmin_daily_raw
          WHERE garmin_daily_raw.dataset = 'stress'::text AND garmin_daily_raw.payload IS NOT NULL AND garmin_daily_raw.payload <> 'null'::jsonb
        ), sp AS (
         SELECT garmin_daily_raw.calendar_date,
            garmin_daily_raw.payload
           FROM garmin_daily_raw
          WHERE garmin_daily_raw.dataset = 'steps'::text AND garmin_daily_raw.payload IS NOT NULL AND garmin_daily_raw.payload <> 'null'::jsonb
        ), wt AS (
         SELECT garmin_daily_raw.calendar_date,
            garmin_daily_raw.payload
           FROM garmin_daily_raw
          WHERE garmin_daily_raw.dataset = 'weight'::text AND garmin_daily_raw.payload IS NOT NULL AND garmin_daily_raw.payload <> 'null'::jsonb
        ), days AS (
         SELECT DISTINCT garmin_daily_raw.calendar_date
           FROM garmin_daily_raw
          WHERE garmin_daily_raw.payload IS NOT NULL AND garmin_daily_raw.payload <> 'null'::jsonb
        )
 SELECT d.calendar_date,
    COALESCE((ds.payload #>> '{movement,steps,value}'::text[])::integer, (sp.payload ->> 'totalSteps'::text)::integer) AS steps,
    (ds.payload #>> '{heartRate,restingValue}'::text[])::integer AS resting_hr,
    COALESCE((ds.payload #>> '{stress,avgLevel}'::text[])::numeric,
        CASE
            WHEN ((st.payload #>> '{values,overallStressLevel}'::text[])::numeric) >= 0::numeric THEN (st.payload #>> '{values,overallStressLevel}'::text[])::numeric
            ELSE NULL::numeric
        END) AS avg_stress,
    (ds.payload #>> '{bodyBattery,maxValue}'::text[])::integer AS body_battery_high,
    (ds.payload #>> '{bodyBattery,minValue}'::text[])::integer AS body_battery_low,
    COALESCE((ds.payload #>> '{bodyBattery,chargedValue}'::text[])::integer, (bb.payload ->> 'charged'::text)::integer) AS body_battery_charged,
    COALESCE((ds.payload #>> '{bodyBattery,drainedValue}'::text[])::integer, (bb.payload ->> 'drained'::text)::integer) AS body_battery_drained,
    (slp.payload ->> 'sleepTimeSeconds'::text)::integer AS sleep_total_s,
    (slp.payload ->> 'deepSleepSeconds'::text)::integer AS deep_s,
    (slp.payload ->> 'lightSleepSeconds'::text)::integer AS light_s,
    (slp.payload ->> 'remSleepSeconds'::text)::integer AS rem_s,
    (slp.payload ->> 'awakeSleepSeconds'::text)::integer AS awake_s,
    (slp.payload #>> '{sleepScores,overall,value}'::text[])::integer AS sleep_score,
    (hrv.payload ->> 'lastNightAvg'::text)::integer AS hrv_last_night_avg,
    (hrv.payload ->> 'weeklyAvg'::text)::integer AS hrv_weekly_avg,
    hrv.payload ->> 'status'::text AS hrv_status,
    (ds.payload #>> '{calories,burnedActive}'::text[])::integer AS active_kcal,
    (ds.payload #>> '{calories,burnedTotal}'::text[])::integer AS total_kcal,
        CASE
            WHEN ds.payload ? 'intensityMinutes'::text THEN COALESCE((ds.payload #>> '{intensityMinutes,moderate}'::text[])::integer, 0) + 2 * COALESCE((ds.payload #>> '{intensityMinutes,vigorous}'::text[])::integer, 0)
            ELSE NULL::integer
        END AS intensity_minutes,
    ((wt.payload #>> '{latestWeight,weight}'::text[])::numeric) / 1000.0 AS weight_kg
   FROM days d
     LEFT JOIN ds ON ds.calendar_date = d.calendar_date
     LEFT JOIN slp ON slp.calendar_date = d.calendar_date
     LEFT JOIN hrv ON hrv.calendar_date = d.calendar_date
     LEFT JOIN bb ON bb.calendar_date = d.calendar_date
     LEFT JOIN st ON st.calendar_date = d.calendar_date
     LEFT JOIN sp ON sp.calendar_date = d.calendar_date
     LEFT JOIN wt ON wt.calendar_date = d.calendar_date;

CREATE VIEW public.training_recovery WITH (security_invoker=true) AS
 WITH me AS (
         SELECT 'e754e7e9-ff46-4788-a02a-a264db8d396d'::uuid AS user_id
        ), my_sessions AS (
         SELECT s_1.id AS session_id,
            (s_1.date AT TIME ZONE 'America/New_York'::text)::date AS session_date,
            s_1.date AS session_at,
            s_1.started_at,
            s_1.completed_at,
            s_1.notes,
            w.name AS workout_name,
            sp.name AS split_name
           FROM sessions s_1
             JOIN me ON me.user_id = s_1.user_id
             LEFT JOIN workouts w ON w.id = s_1.workout_id
             LEFT JOIN splits sp ON sp.id = w.split_id
        ), my_checkins AS (
         SELECT c_1.id,
            c_1.user_id,
            c_1.session_date,
            c_1.split_name,
            c_1.day_name,
            c_1.feel,
            c_1.effort,
            c_1.sleep,
            c_1.soreness,
            c_1.diet_quality,
            c_1.took_preworkout,
            c_1.created_at
           FROM workout_checkins c_1
             JOIN me ON me.user_id = c_1.user_id
        ), days AS (
         SELECT my_sessions.session_date
           FROM my_sessions
        UNION
         SELECT my_checkins.session_date
           FROM my_checkins
        )
 SELECT d.session_date,
    s.session_id,
    s.split_name,
    s.workout_name,
    s.session_at,
    s.started_at,
    s.completed_at,
    s.notes,
    c.id AS checkin_id,
    c.split_name AS checkin_split_name,
    c.day_name AS checkin_day_name,
    c.feel,
    c.effort,
    c.sleep AS checkin_sleep,
    c.soreness,
    c.diet_quality,
    c.took_preworkout,
    g.steps,
    g.resting_hr,
    g.avg_stress,
    g.body_battery_high,
    g.body_battery_low,
    g.body_battery_charged,
    g.body_battery_drained,
    g.active_kcal,
    g.total_kcal,
    g.intensity_minutes,
    g.weight_kg,
    g.sleep_total_s AS prior_night_sleep_total_s,
    g.deep_s AS prior_night_deep_s,
    g.light_s AS prior_night_light_s,
    g.rem_s AS prior_night_rem_s,
    g.awake_s AS prior_night_awake_s,
    g.sleep_score AS prior_night_sleep_score,
    g.hrv_last_night_avg AS prior_night_hrv_avg,
    g.hrv_weekly_avg,
    g.hrv_status,
    n.sleep_total_s AS next_night_sleep_total_s,
    n.sleep_score AS next_night_sleep_score,
    n.hrv_last_night_avg AS next_night_hrv_avg
   FROM days d
     LEFT JOIN my_sessions s ON s.session_date = d.session_date
     LEFT JOIN LATERAL ( SELECT c_1.id,
            c_1.user_id,
            c_1.session_date,
            c_1.split_name,
            c_1.day_name,
            c_1.feel,
            c_1.effort,
            c_1.sleep,
            c_1.soreness,
            c_1.diet_quality,
            c_1.took_preworkout,
            c_1.created_at
           FROM my_checkins c_1
          WHERE c_1.session_date = d.session_date
          ORDER BY c_1.created_at DESC
         LIMIT 1) c ON true
     LEFT JOIN garmin_daily g ON g.calendar_date = d.session_date
     LEFT JOIN garmin_daily n ON n.calendar_date = (d.session_date + 1)
  ORDER BY d.session_date DESC, s.session_at DESC;

-- FUNCTIONS
-- NOTE: exercise_usage_stats reads auth.users, which does not exist on Neon. It must be rewritten there.

CREATE OR REPLACE FUNCTION public.roi_is_allowed()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select exists (
    select 1 from public.roi_allowed_emails
    where lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  );
$function$
;

CREATE OR REPLACE FUNCTION public.increment_ai_usage(p_user_id uuid, p_buckets text[])
 RETURNS integer[]
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  b text;
  c integer;
  result integer[] := '{}';
begin
  foreach b in array p_buckets loop
    insert into public.ai_usage (user_id, bucket, count)
    values (p_user_id, b, 1)
    on conflict (user_id, bucket)
    do update set count = public.ai_usage.count + 1, updated_at = now()
    returning count into c;
    result := result || c;
  end loop;
  return result;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.exercise_usage_stats(p_exercise_id uuid)
 RETURNS TABLE(slot_count integer, user_count integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if auth.uid() is null
     or auth.uid() <> (select id from auth.users where email = '__ADMIN_EMAIL__') then
    raise exception 'not authorized';
  end if;

  return query
  select
    count(*)::int                  as slot_count,
    count(distinct s.user_id)::int as user_count
  from public.workout_exercises we
  join public.workouts w on w.id = we.workout_id
  join public.splits   s on s.id = w.split_id
  where we.exercise_id = p_exercise_id;
end;
$function$
;

-- ROW LEVEL SECURITY

ALTER TABLE public.ai_usage ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cardio_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.exercise_swaps ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.exercises ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.garmin_activities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.garmin_daily_raw ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.garmin_sync_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.historical_lift_sets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lift_sets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notification_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notification_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.nutrition_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.roi_advertisers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.roi_allowed_emails ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.roi_broadstreet_placements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.roi_report_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.roi_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.roi_url_cache ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sms_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.splits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workout_checkins ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workout_exercises ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workouts ENABLE ROW LEVEL SECURITY;

-- POLICIES (54)

CREATE POLICY cardio_sessions_delete_own ON public.cardio_sessions AS PERMISSIVE FOR DELETE TO public
  USING ((user_id = ( SELECT auth.uid() AS uid)));
CREATE POLICY cardio_sessions_insert_own ON public.cardio_sessions AS PERMISSIVE FOR INSERT TO public
  WITH CHECK ((user_id = ( SELECT auth.uid() AS uid)));
CREATE POLICY cardio_sessions_select_own ON public.cardio_sessions AS PERMISSIVE FOR SELECT TO public
  USING ((user_id = ( SELECT auth.uid() AS uid)));
CREATE POLICY cardio_sessions_update_own ON public.cardio_sessions AS PERMISSIVE FOR UPDATE TO public
  USING ((user_id = ( SELECT auth.uid() AS uid)))
  WITH CHECK ((user_id = ( SELECT auth.uid() AS uid)));
CREATE POLICY exercise_swaps_delete_own ON public.exercise_swaps AS PERMISSIVE FOR DELETE TO public
  USING ((user_id = ( SELECT auth.uid() AS uid)));
CREATE POLICY exercise_swaps_insert_own ON public.exercise_swaps AS PERMISSIVE FOR INSERT TO authenticated
  WITH CHECK (((user_id = ( SELECT auth.uid() AS uid)) AND ((COALESCE(is_global, false) = false) OR (( SELECT (auth.jwt() ->> 'email'::text)) = '__ADMIN_EMAIL__'::text))));
CREATE POLICY exercise_swaps_select_global_or_own ON public.exercise_swaps AS PERMISSIVE FOR SELECT TO public
  USING (((is_global = true) OR (user_id = ( SELECT auth.uid() AS uid))));
CREATE POLICY exercise_swaps_update_own ON public.exercise_swaps AS PERMISSIVE FOR UPDATE TO authenticated
  USING ((user_id = ( SELECT auth.uid() AS uid)))
  WITH CHECK (((user_id = ( SELECT auth.uid() AS uid)) AND ((COALESCE(is_global, false) = false) OR (( SELECT (auth.jwt() ->> 'email'::text)) = '__ADMIN_EMAIL__'::text))));
CREATE POLICY exercises_delete_admin ON public.exercises AS PERMISSIVE FOR DELETE TO authenticated
  USING ((( SELECT (auth.jwt() ->> 'email'::text)) = '__ADMIN_EMAIL__'::text));
CREATE POLICY exercises_insert_authenticated ON public.exercises AS PERMISSIVE FOR INSERT TO public
  WITH CHECK ((( SELECT auth.uid() AS uid) IS NOT NULL));
CREATE POLICY exercises_select_authenticated ON public.exercises AS PERMISSIVE FOR SELECT TO public
  USING ((( SELECT auth.uid() AS uid) IS NOT NULL));
CREATE POLICY exercises_update_admin ON public.exercises AS PERMISSIVE FOR UPDATE TO authenticated
  USING ((( SELECT (auth.jwt() ->> 'email'::text)) = '__ADMIN_EMAIL__'::text))
  WITH CHECK ((( SELECT (auth.jwt() ->> 'email'::text)) = '__ADMIN_EMAIL__'::text));
CREATE POLICY historical_lift_sets_select_own ON public.historical_lift_sets AS PERMISSIVE FOR SELECT TO public
  USING ((( SELECT auth.uid() AS uid) = user_id));
CREATE POLICY lift_sets_delete_own ON public.lift_sets AS PERMISSIVE FOR DELETE TO public
  USING ((EXISTS ( SELECT 1
   FROM sessions s
  WHERE ((s.id = lift_sets.session_id) AND (s.user_id = ( SELECT auth.uid() AS uid))))));
CREATE POLICY lift_sets_insert_own ON public.lift_sets AS PERMISSIVE FOR INSERT TO public
  WITH CHECK ((EXISTS ( SELECT 1
   FROM sessions s
  WHERE ((s.id = lift_sets.session_id) AND (s.user_id = ( SELECT auth.uid() AS uid))))));
CREATE POLICY lift_sets_select_own ON public.lift_sets AS PERMISSIVE FOR SELECT TO public
  USING ((EXISTS ( SELECT 1
   FROM sessions s
  WHERE ((s.id = lift_sets.session_id) AND (s.user_id = ( SELECT auth.uid() AS uid))))));
CREATE POLICY lift_sets_update_own ON public.lift_sets AS PERMISSIVE FOR UPDATE TO public
  USING ((EXISTS ( SELECT 1
   FROM sessions s
  WHERE ((s.id = lift_sets.session_id) AND (s.user_id = ( SELECT auth.uid() AS uid))))))
  WITH CHECK ((EXISTS ( SELECT 1
   FROM sessions s
  WHERE ((s.id = lift_sets.session_id) AND (s.user_id = ( SELECT auth.uid() AS uid))))));
CREATE POLICY notification_log_read_own ON public.notification_log AS PERMISSIVE FOR SELECT TO authenticated
  USING ((( SELECT auth.uid() AS uid) = user_id));
CREATE POLICY "Users manage own notification settings" ON public.notification_settings AS PERMISSIVE FOR ALL TO public
  USING ((auth.uid() = user_id))
  WITH CHECK ((auth.uid() = user_id));
CREATE POLICY nutrition_settings_own ON public.nutrition_settings AS PERMISSIVE FOR ALL TO authenticated
  USING ((( SELECT auth.uid() AS uid) = user_id))
  WITH CHECK ((( SELECT auth.uid() AS uid) = user_id));
CREATE POLICY profiles_delete_own ON public.profiles AS PERMISSIVE FOR DELETE TO public
  USING ((id = ( SELECT auth.uid() AS uid)));
CREATE POLICY profiles_insert_own ON public.profiles AS PERMISSIVE FOR INSERT TO public
  WITH CHECK ((id = ( SELECT auth.uid() AS uid)));
CREATE POLICY profiles_select_own ON public.profiles AS PERMISSIVE FOR SELECT TO public
  USING ((id = ( SELECT auth.uid() AS uid)));
CREATE POLICY profiles_update_own ON public.profiles AS PERMISSIVE FOR UPDATE TO public
  USING ((id = ( SELECT auth.uid() AS uid)))
  WITH CHECK ((id = ( SELECT auth.uid() AS uid)));
CREATE POLICY "Users manage own push subscriptions" ON public.push_subscriptions AS PERMISSIVE FOR ALL TO public
  USING ((auth.uid() = user_id))
  WITH CHECK ((auth.uid() = user_id));
CREATE POLICY roi_advertisers_all ON public.roi_advertisers AS PERMISSIVE FOR ALL TO authenticated
  USING (roi_is_allowed())
  WITH CHECK (roi_is_allowed());
CREATE POLICY roi_allowed_emails_delete ON public.roi_allowed_emails AS PERMISSIVE FOR DELETE TO authenticated
  USING ((roi_is_allowed() AND (lower(email) <> lower(COALESCE((auth.jwt() ->> 'email'::text), ''::text)))));
CREATE POLICY roi_allowed_emails_insert ON public.roi_allowed_emails AS PERMISSIVE FOR INSERT TO authenticated
  WITH CHECK (roi_is_allowed());
CREATE POLICY roi_allowed_emails_select ON public.roi_allowed_emails AS PERMISSIVE FOR SELECT TO authenticated
  USING (roi_is_allowed());
CREATE POLICY roi_broadstreet_placements_all ON public.roi_broadstreet_placements AS PERMISSIVE FOR ALL TO authenticated
  USING (roi_is_allowed())
  WITH CHECK (roi_is_allowed());
CREATE POLICY roi_report_jobs_all ON public.roi_report_jobs AS PERMISSIVE FOR ALL TO authenticated
  USING (roi_is_allowed())
  WITH CHECK (roi_is_allowed());
CREATE POLICY roi_reports_all ON public.roi_reports AS PERMISSIVE FOR ALL TO authenticated
  USING (roi_is_allowed())
  WITH CHECK (roi_is_allowed());
CREATE POLICY roi_url_cache_all ON public.roi_url_cache AS PERMISSIVE FOR ALL TO authenticated
  USING (roi_is_allowed())
  WITH CHECK (roi_is_allowed());
CREATE POLICY sessions_delete_own ON public.sessions AS PERMISSIVE FOR DELETE TO public
  USING ((user_id = ( SELECT auth.uid() AS uid)));
CREATE POLICY sessions_insert_own ON public.sessions AS PERMISSIVE FOR INSERT TO public
  WITH CHECK ((user_id = ( SELECT auth.uid() AS uid)));
CREATE POLICY sessions_select_own ON public.sessions AS PERMISSIVE FOR SELECT TO public
  USING ((user_id = ( SELECT auth.uid() AS uid)));
CREATE POLICY sessions_update_own ON public.sessions AS PERMISSIVE FOR UPDATE TO public
  USING ((user_id = ( SELECT auth.uid() AS uid)))
  WITH CHECK ((user_id = ( SELECT auth.uid() AS uid)));
CREATE POLICY sms_settings_own ON public.sms_settings AS PERMISSIVE FOR ALL TO authenticated
  USING ((( SELECT auth.uid() AS uid) = user_id))
  WITH CHECK ((( SELECT auth.uid() AS uid) = user_id));
CREATE POLICY splits_delete_own ON public.splits AS PERMISSIVE FOR DELETE TO public
  USING ((user_id = ( SELECT auth.uid() AS uid)));
CREATE POLICY splits_insert_own ON public.splits AS PERMISSIVE FOR INSERT TO public
  WITH CHECK ((user_id = ( SELECT auth.uid() AS uid)));
CREATE POLICY splits_select_own ON public.splits AS PERMISSIVE FOR SELECT TO public
  USING ((user_id = ( SELECT auth.uid() AS uid)));
CREATE POLICY splits_update_own ON public.splits AS PERMISSIVE FOR UPDATE TO public
  USING ((user_id = ( SELECT auth.uid() AS uid)))
  WITH CHECK ((user_id = ( SELECT auth.uid() AS uid)));
CREATE POLICY "Users can delete own checkins" ON public.workout_checkins AS PERMISSIVE FOR DELETE TO public
  USING ((auth.uid() = user_id));
CREATE POLICY "Users can insert own checkins" ON public.workout_checkins AS PERMISSIVE FOR INSERT TO public
  WITH CHECK ((auth.uid() = user_id));
CREATE POLICY "Users can update own checkins" ON public.workout_checkins AS PERMISSIVE FOR UPDATE TO public
  USING ((auth.uid() = user_id))
  WITH CHECK ((auth.uid() = user_id));
CREATE POLICY "Users can view own checkins" ON public.workout_checkins AS PERMISSIVE FOR SELECT TO public
  USING ((auth.uid() = user_id));
CREATE POLICY workout_exercises_delete_own ON public.workout_exercises AS PERMISSIVE FOR DELETE TO public
  USING ((EXISTS ( SELECT 1
   FROM (workouts w
     JOIN splits s ON ((s.id = w.split_id)))
  WHERE ((w.id = workout_exercises.workout_id) AND (s.user_id = ( SELECT auth.uid() AS uid))))));
CREATE POLICY workout_exercises_insert_own ON public.workout_exercises AS PERMISSIVE FOR INSERT TO public
  WITH CHECK ((EXISTS ( SELECT 1
   FROM (workouts w
     JOIN splits s ON ((s.id = w.split_id)))
  WHERE ((w.id = workout_exercises.workout_id) AND (s.user_id = ( SELECT auth.uid() AS uid))))));
CREATE POLICY workout_exercises_select_own ON public.workout_exercises AS PERMISSIVE FOR SELECT TO public
  USING ((EXISTS ( SELECT 1
   FROM (workouts w
     JOIN splits s ON ((s.id = w.split_id)))
  WHERE ((w.id = workout_exercises.workout_id) AND (s.user_id = ( SELECT auth.uid() AS uid))))));
CREATE POLICY workout_exercises_update_own ON public.workout_exercises AS PERMISSIVE FOR UPDATE TO public
  USING ((EXISTS ( SELECT 1
   FROM (workouts w
     JOIN splits s ON ((s.id = w.split_id)))
  WHERE ((w.id = workout_exercises.workout_id) AND (s.user_id = ( SELECT auth.uid() AS uid))))))
  WITH CHECK ((EXISTS ( SELECT 1
   FROM (workouts w
     JOIN splits s ON ((s.id = w.split_id)))
  WHERE ((w.id = workout_exercises.workout_id) AND (s.user_id = ( SELECT auth.uid() AS uid))))));
CREATE POLICY workouts_delete_own ON public.workouts AS PERMISSIVE FOR DELETE TO public
  USING ((EXISTS ( SELECT 1
   FROM splits s
  WHERE ((s.id = workouts.split_id) AND (s.user_id = ( SELECT auth.uid() AS uid))))));
CREATE POLICY workouts_insert_own ON public.workouts AS PERMISSIVE FOR INSERT TO public
  WITH CHECK ((EXISTS ( SELECT 1
   FROM splits s
  WHERE ((s.id = workouts.split_id) AND (s.user_id = ( SELECT auth.uid() AS uid))))));
CREATE POLICY workouts_select_own ON public.workouts AS PERMISSIVE FOR SELECT TO public
  USING ((EXISTS ( SELECT 1
   FROM splits s
  WHERE ((s.id = workouts.split_id) AND (s.user_id = ( SELECT auth.uid() AS uid))))));
CREATE POLICY workouts_update_own ON public.workouts AS PERMISSIVE FOR UPDATE TO public
  USING ((EXISTS ( SELECT 1
   FROM splits s
  WHERE ((s.id = workouts.split_id) AND (s.user_id = ( SELECT auth.uid() AS uid))))))
  WITH CHECK ((EXISTS ( SELECT 1
   FROM splits s
  WHERE ((s.id = workouts.split_id) AND (s.user_id = ( SELECT auth.uid() AS uid))))));
