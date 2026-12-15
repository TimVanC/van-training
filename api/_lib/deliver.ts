import type { SupabaseClient } from '@supabase/supabase-js';
import { smsText } from '../../src/lib/nutrition.js';
import type { ReminderMessage } from '../../src/lib/reminders.js';
import { sendToSubscriptions, type SubscriptionRow } from './push.js';
import { TWILIO_UNSUBSCRIBED, sendSms, smsConfigured } from './sms.js';

/**
 * One place every notification goes through. Tries the preferred channel
 * first and falls back to the other if nothing got through, and records each
 * attempt in notification_log so "did it send?" always has an answer.
 */

export type Channel = 'push' | 'sms';

/** Scheduled texts per user per day; matches the frequency users consent to. */
export const SMS_DAILY_CAP = 4;

export interface DeliverOptions {
  /** What this is, for the log: "workout-morning", "nutrition-wake", "test"… */
  kind: string;
  prefer: Channel;
  /** Try the other channel when the preferred one reaches nobody. Default true. */
  fallback?: boolean;
  /** Add the STOP/HELP line to the text version. */
  smsOptOutLine?: boolean;
  /** Count against the daily text cap (off for user-triggered tests). Default true. */
  capped?: boolean;
}

export interface DeliverResult {
  /** The channel that got through, if any. */
  channel: Channel | null;
  /** Devices or phones reached. */
  sent: number;
  /** Why each attempted channel did not deliver. */
  errors: Partial<Record<Channel, string>>;
}

interface SmsRow {
  phone: string;
  enabled: boolean;
  consented_at: string | null;
}

async function log(
  supabase: SupabaseClient,
  userId: string,
  kind: string,
  channel: Channel | 'none',
  status: 'sent' | 'failed' | 'skipped',
  detail: string | null,
): Promise<void> {
  const { error } = await supabase
    .from('notification_log')
    .insert({ user_id: userId, kind, channel, status, detail: detail?.slice(0, 300) ?? null });
  if (error) console.error('notification_log insert failed', error);
}

async function tryPush(supabase: SupabaseClient, userId: string, message: ReminderMessage): Promise<{ sent: number; error?: string }> {
  const { data, error } = await supabase
    .from('push_subscriptions')
    .select('id, user_id, endpoint, p256dh, auth')
    .eq('user_id', userId);
  if (error) return { sent: 0, error: 'Could not read registered devices' };
  const subscriptions = (data ?? []) as SubscriptionRow[];
  if (subscriptions.length === 0) return { sent: 0, error: 'No device is registered for push' };
  try {
    const result = await sendToSubscriptions(supabase, subscriptions, message);
    if (result.sent > 0) return { sent: result.sent };
    return {
      sent: 0,
      error: result.removed > 0 ? 'The registered device is no longer reachable and was removed' : 'The push service rejected the message',
    };
  } catch (err) {
    return { sent: 0, error: err instanceof Error ? err.message : 'Push failed' };
  }
}

async function textsSentSince(supabase: SupabaseClient, userId: string, since: Date): Promise<number> {
  const { count } = await supabase
    .from('notification_log')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId)
    .eq('channel', 'sms')
    .eq('status', 'sent')
    .neq('kind', 'test')
    .neq('kind', 'sms-opt-in')
    .gte('created_at', since.toISOString());
  return count ?? 0;
}

async function trySms(
  supabase: SupabaseClient,
  userId: string,
  message: ReminderMessage,
  options: DeliverOptions,
): Promise<{ sent: number; error?: string }> {
  if (!smsConfigured()) return { sent: 0, error: 'Text messaging is not set up yet' };
  const { data } = await supabase.from('sms_settings').select('phone, enabled, consented_at').eq('user_id', userId).maybeSingle();
  const row = data as SmsRow | null;
  if (!row || !row.enabled || !row.consented_at) return { sent: 0, error: 'Text reminders are off' };
  if (options.capped !== false) {
    const sentToday = await textsSentSince(supabase, userId, new Date(Date.now() - 24 * 60 * 60 * 1000));
    if (sentToday >= SMS_DAILY_CAP) return { sent: 0, error: `Daily limit of ${SMS_DAILY_CAP} texts reached` };
  }
  const result = await sendSms(row.phone, smsText(message, options.smsOptOutLine === true));
  if (result.ok) return { sent: 1 };
  if (result.code === TWILIO_UNSUBSCRIBED) {
    // They replied STOP: honor it here too so we stop trying.
    await supabase.from('sms_settings').update({ enabled: false, consented_at: null }).eq('user_id', userId);
    return { sent: 0, error: 'This number opted out by replying STOP' };
  }
  return { sent: 0, error: result.message };
}

export async function deliver(
  supabase: SupabaseClient,
  userId: string,
  message: ReminderMessage,
  options: DeliverOptions,
): Promise<DeliverResult> {
  const order: Channel[] = options.prefer === 'sms' ? ['sms', 'push'] : ['push', 'sms'];
  const channels = options.fallback === false ? order.slice(0, 1) : order;
  const errors: DeliverResult['errors'] = {};

  for (const channel of channels) {
    const attempt = channel === 'push' ? await tryPush(supabase, userId, message) : await trySms(supabase, userId, message, options);
    if (attempt.sent > 0) {
      await log(supabase, userId, options.kind, channel, 'sent', message.body);
      return { channel, sent: attempt.sent, errors };
    }
    errors[channel] = attempt.error ?? 'Not delivered';
  }

  const detail = channels.map((c) => `${c}: ${errors[c]}`).join('; ');
  await log(supabase, userId, options.kind, 'none', 'failed', detail);
  return { channel: null, sent: 0, errors };
}

/** Records a reminder that was deliberately not sent. */
export async function logSkipped(supabase: SupabaseClient, userId: string, kind: string, reason: string): Promise<void> {
  await log(supabase, userId, kind, 'none', 'skipped', reason);
}

/** Sends the one-time "you're signed up" text. Returns false if it could not go out yet. */
export async function sendOptInConfirmation(supabase: SupabaseClient, userId: string, phone: string, text: string): Promise<boolean> {
  if (!smsConfigured()) return false;
  const result = await sendSms(phone, text);
  await log(supabase, userId, 'sms-opt-in', 'sms', result.ok ? 'sent' : 'failed', result.ok ? text : result.message);
  if (!result.ok && result.code === TWILIO_UNSUBSCRIBED) {
    await supabase.from('sms_settings').update({ enabled: false, consented_at: null }).eq('user_id', userId);
  }
  return result.ok;
}
