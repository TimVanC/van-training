/**
 * Text messages through Twilio's REST API. Needs TWILIO_ACCOUNT_SID,
 * TWILIO_FROM_NUMBER and either an API key pair (TWILIO_API_KEY_SID +
 * TWILIO_API_KEY_SECRET) or TWILIO_AUTH_TOKEN. Until those are set every
 * send reports "not configured" and callers fall back to push.
 */

export type SmsResult =
  | { ok: true; sid: string }
  | { ok: false; code: number | null; message: string };

/** Twilio's code for "this number replied STOP". */
export const TWILIO_UNSUBSCRIBED = 21610;

interface TwilioConfig {
  accountSid: string;
  user: string;
  secret: string;
  from: string;
}

function readConfig(): TwilioConfig | null {
  const accountSid = process.env.TWILIO_ACCOUNT_SID;
  const from = process.env.TWILIO_FROM_NUMBER;
  if (!accountSid || !from) return null;
  const keySid = process.env.TWILIO_API_KEY_SID;
  const keySecret = process.env.TWILIO_API_KEY_SECRET;
  if (keySid && keySecret) return { accountSid, user: keySid, secret: keySecret, from };
  const authToken = process.env.TWILIO_AUTH_TOKEN;
  if (authToken) return { accountSid, user: accountSid, secret: authToken, from };
  return null;
}

export function smsConfigured(): boolean {
  return readConfig() !== null;
}

export async function sendSms(to: string, body: string): Promise<SmsResult> {
  const config = readConfig();
  if (!config) return { ok: false, code: null, message: 'Text messaging is not configured' };
  try {
    const response = await fetch(
      `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(config.accountSid)}/Messages.json`,
      {
        method: 'POST',
        headers: {
          Authorization: `Basic ${Buffer.from(`${config.user}:${config.secret}`).toString('base64')}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({ To: to, From: config.from, Body: body }).toString(),
        signal: AbortSignal.timeout(10_000),
      },
    );
    const json = (await response.json().catch(() => ({}))) as { sid?: string; code?: number; message?: string };
    if (response.ok && json.sid) return { ok: true, sid: json.sid };
    return { ok: false, code: json.code ?? null, message: json.message ?? `Twilio returned ${response.status}` };
  } catch (error) {
    return { ok: false, code: null, message: error instanceof Error ? error.message : 'Request failed' };
  }
}
