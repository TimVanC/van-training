import type { VercelRequest, VercelResponse } from '@vercel/node';
import { createClient } from '@supabase/supabase-js';
import {
  computeUpNext,
  eveningMessage,
  localTimeIn,
  morningMessage,
  reminderDue,
  type ReminderKind,
  type ReminderSettings,
  type UpNextSession,
  type UpNextSplit,
} from '../src/lib/reminders.js';
import {
  SMS_OPT_IN_CONFIRMATION,
  checkinMessage,
  dueCheckins,
  nutritionLocalTime,
  type NutritionPlan,
} from '../src/lib/nutrition.js';
import { deliver, logSkipped, sendOptInConfirmation } from './_lib/deliver.js';
import { smsConfigured } from './_lib/sms.js';
import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * Cron target (Supabase pg_cron hits this every 10 minutes with the
 * CRON_SECRET bearer token). Each run sends, at the right local time and at
 * most once a day each:
 *  - workout reminders (morning and evening), by push with text as the backup
 *  - nutrition check-ins (four a day), by text with push as the backup
 *  - the one-time confirmation text for anyone who just opted in to texts
 */

interface SettingsRow {
  user_id: string;
  enabled: boolean;
  morning_enabled: boolean;
  morning_time: string;
  evening_enabled: boolean;
  evening_time: string;
  days: number[] | null;
  timezone: string | null;
  last_morning_sent_on: string | null;
  last_evening_sent_on: string | null;
}

interface SessionQueryRow {
  date: string;
  workouts:
    | { name: string; splits: { name: string } | { name: string }[] | null }
    | Array<{ name: string; splits: { name: string } | { name: string }[] | null }>
    | null;
}

interface SplitQueryRow {
  name: string;
  is_preferred: boolean | null;
  workouts: Array<{ name: string; order_index: number }> | null;
}

function unwrap<T>(value: T | T[] | null): T | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value;
}

function toSettings(row: SettingsRow): ReminderSettings {
  return {
    enabled: row.enabled,
    morningEnabled: row.morning_enabled,
    morningTime: row.morning_time,
    eveningEnabled: row.evening_enabled,
    eveningTime: row.evening_time,
    days: row.days ?? [0, 1, 2, 3, 4, 5, 6],
    timezone: row.timezone ?? 'America/New_York',
    lastMorningSentOn: row.last_morning_sent_on,
    lastEveningSentOn: row.last_evening_sent_on,
  };
}

interface Training {
  upNext: ReturnType<typeof computeUpNext>;
  trainedToday: boolean;
}

/** Which split day is up, and whether anything was logged on this local date. */
async function loadTraining(supabase: SupabaseClient, userId: string, timezone: string, dateKey: string): Promise<Training> {
  const [sessionsResult, splitsResult] = await Promise.all([
    supabase
      .from('sessions')
      .select('date, workouts(name, splits(name))')
      .eq('user_id', userId)
      .order('date', { ascending: true }),
    supabase.from('splits').select('name, is_preferred, workouts(name, order_index)').eq('user_id', userId),
  ]);
  if (sessionsResult.error) throw sessionsResult.error;
  if (splitsResult.error) throw splitsResult.error;

  const sessions: UpNextSession[] = ((sessionsResult.data ?? []) as SessionQueryRow[]).map((s) => {
    const workout = unwrap(s.workouts);
    const split = workout ? unwrap(workout.splits) : null;
    return { date: s.date, dayName: workout?.name ?? 'Workout', splitName: split?.name ?? '' };
  });
  const splits = (splitsResult.data ?? []) as SplitQueryRow[];
  const upNext = computeUpNext(
    sessions,
    splits.map((s): UpNextSplit => ({
      name: s.name,
      isPreferred: s.is_preferred === true,
      workouts: s.workouts ?? [],
    })),
  );
  const trainedToday = sessions.some((s) => localTimeIn(new Date(s.date), timezone).dateKey === dateKey);
  return { upNext, trainedToday };
}

interface NutritionRow {
  user_id: string;
  calories: number;
  protein: number;
  carbs: number | null;
  fat: number | null;
  water_oz: number;
  wake_time: string;
  bed_time: string;
  timezone: string | null;
  sent_day: string | null;
  sent_ids: string[] | null;
}

interface NutritionSummary {
  userId: string;
  checkin: string;
  channel: string | null;
}

async function sendNutritionCheckins(supabase: SupabaseClient, now: Date): Promise<NutritionSummary[]> {
  const { data, error } = await supabase.from('nutrition_settings').select('*').eq('enabled', true);
  if (error) throw error;
  const summary: NutritionSummary[] = [];

  for (const row of (data ?? []) as NutritionRow[]) {
    const timezone = row.timezone ?? 'America/New_York';
    const plan: NutritionPlan = {
      calories: row.calories,
      protein: row.protein,
      carbs: row.carbs,
      fat: row.fat,
      waterOz: row.water_oz,
      wakeTime: row.wake_time,
      bedTime: row.bed_time,
    };
    const local = nutritionLocalTime(now, timezone);
    const due = dueCheckins(plan, local, row.sent_day, row.sent_ids ?? []);
    if (due.length === 0) continue;

    // If the cron fell behind and two windows are open, only the latest is useful.
    const checkin = due[due.length - 1];
    const training = await loadTraining(supabase, row.user_id, timezone, localTimeIn(now, timezone).dateKey);
    const message = checkinMessage(checkin, plan, {
      upNextDay: training.upNext?.dayName ?? null,
      trainedToday: training.trainedToday,
    });
    const result = await deliver(supabase, row.user_id, message, {
      kind: `nutrition-${checkin.id}`,
      prefer: 'sms',
      // Carriers want opt-out instructions regularly; once a day is enough.
      smsOptOutLine: checkin.id === 'wake',
    });

    const alreadySent = row.sent_day === local.dayKey ? (row.sent_ids ?? []) : [];
    const { error: updateError } = await supabase
      .from('nutrition_settings')
      .update({ sent_day: local.dayKey, sent_ids: [...new Set([...alreadySent, ...due.map((c) => c.id)])] })
      .eq('user_id', row.user_id);
    if (updateError) throw updateError;
    summary.push({ userId: row.user_id, checkin: checkin.id, channel: result.channel });
  }
  return summary;
}

/** Sends the "you're signed up" text to anyone who opted in since the last run. */
async function sendPendingConfirmations(supabase: SupabaseClient): Promise<number> {
  if (!smsConfigured()) return 0;
  const { data, error } = await supabase
    .from('sms_settings')
    .select('user_id, phone')
    .eq('enabled', true)
    .not('consented_at', 'is', null)
    .is('confirmation_sent_at', null);
  if (error) throw error;
  let sent = 0;
  for (const row of (data ?? []) as Array<{ user_id: string; phone: string }>) {
    const ok = await sendOptInConfirmation(supabase, row.user_id, row.phone, SMS_OPT_IN_CONFIRMATION);
    // Stamp it either way: a failure is in the log, and retrying every 10 minutes would spam.
    await supabase.from('sms_settings').update({ confirmation_sent_at: new Date().toISOString() }).eq('user_id', row.user_id);
    if (ok) sent += 1;
  }
  return sent;
}

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST' && req.method !== 'GET') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const cronSecret = process.env.CRON_SECRET;
  const authHeader = req.headers.authorization ?? '';
  if (!cronSecret || authHeader !== `Bearer ${cronSecret}`) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  try {
    const supabaseUrl = process.env.SUPABASE_URL;
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!supabaseUrl || !serviceRoleKey) {
      throw new Error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY');
    }
    const supabase = createClient(supabaseUrl, serviceRoleKey);
    const now = new Date();

    const { data: settingsRows, error: settingsError } = await supabase
      .from('notification_settings')
      .select('*')
      .eq('enabled', true);
    if (settingsError) throw settingsError;

    const summary: Array<{ userId: string; kind: ReminderKind; sent: number; skipped?: string }> = [];

    // People getting nutrition check-ins already have the workout reminder
    // folded into those texts, so a failed push does not also spend a text.
    const { data: nutritionUsers } = await supabase.from('nutrition_settings').select('user_id').eq('enabled', true);
    const hasCheckins = new Set(((nutritionUsers ?? []) as Array<{ user_id: string }>).map((r) => r.user_id));

    for (const row of (settingsRows ?? []) as SettingsRow[]) {
      const settings = toSettings(row);
      const local = localTimeIn(now, settings.timezone);
      const due = (['morning', 'evening'] as const).filter((kind) => reminderDue(kind, settings, local));
      if (due.length === 0) continue;

      const training = await loadTraining(supabase, row.user_id, settings.timezone, local.dateKey);

      for (const kind of due) {
        const column = kind === 'morning' ? 'last_morning_sent_on' : 'last_evening_sent_on';
        let sent = 0;
        let skipped: string | undefined;
        if (training.trainedToday) {
          skipped = 'already trained today';
          await logSkipped(supabase, row.user_id, `workout-${kind}`, 'Already trained today');
        } else {
          const message = kind === 'morning' ? morningMessage(training.upNext) : eveningMessage(training.upNext);
          const result = await deliver(supabase, row.user_id, message, {
            kind: `workout-${kind}`,
            prefer: 'push',
            fallback: !hasCheckins.has(row.user_id),
          });
          sent = result.sent;
          if (!result.channel) skipped = 'not delivered';
        }
        // Mark the day as handled either way so a skipped reminder doesn't
        // retry on every tick for the rest of the window.
        const { error: updateError } = await supabase
          .from('notification_settings')
          .update({ [column]: local.dateKey })
          .eq('user_id', row.user_id);
        if (updateError) throw updateError;
        summary.push({ userId: row.user_id, kind, sent, skipped });
      }
    }

    const nutrition = await sendNutritionCheckins(supabase, now);
    const confirmations = await sendPendingConfirmations(supabase);

    // Keep the delivery log to a month.
    await supabase
      .from('notification_log')
      .delete()
      .lt('created_at', new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString());

    res.status(200).json({ checked: settingsRows?.length ?? 0, reminders: summary, nutrition, confirmations });
  } catch (error) {
    console.error('Error in sendReminders:', error);
    res.status(500).json({ error: 'Internal Server Error' });
  }
}
