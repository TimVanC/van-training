import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { formatPhone, toE164 } from '../lib/phone.js';
import { supabase } from '../utils/supabaseClient';

interface Status {
  kind: 'ok' | 'error';
  text: string;
}

/**
 * Opt-in form for text message reminders. Texts are only ever sent to a
 * number saved here with the consent box ticked; turning them off clears the
 * consent.
 */
function SmsSettings({ userId }: { userId: string }): React.JSX.Element {
  const [phone, setPhone] = useState('');
  const [consent, setConsent] = useState(false);
  const [savedPhone, setSavedPhone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<Status | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const { data } = await supabase
        .from('sms_settings')
        .select('phone, enabled')
        .eq('user_id', userId)
        .maybeSingle();
      if (cancelled || !data) return;
      const row = data as { phone: string; enabled: boolean };
      setPhone(formatPhone(row.phone));
      if (row.enabled) setSavedPhone(row.phone);
    })();
    return () => {
      cancelled = true;
    };
  }, [userId]);

  async function save(enabled: boolean, e164: string): Promise<boolean> {
    setBusy(true);
    const now = new Date().toISOString();
    const { error } = await supabase.from('sms_settings').upsert(
      {
        user_id: userId,
        phone: e164,
        enabled,
        consented_at: enabled ? now : null,
        // Cleared on every opt-in so the server sends a fresh confirmation text.
        confirmation_sent_at: null,
        updated_at: now,
      },
      { onConflict: 'user_id' },
    );
    setBusy(false);
    return !error;
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>): Promise<void> {
    e.preventDefault();
    setStatus(null);
    const e164 = toE164(phone);
    if (!e164) {
      setStatus({ kind: 'error', text: 'Enter a 10-digit US mobile number.' });
      return;
    }
    if (!consent) {
      setStatus({ kind: 'error', text: 'Tick the box to agree to receive texts.' });
      return;
    }
    if (await save(true, e164)) {
      setSavedPhone(e164);
      setConsent(false);
      setStatus({ kind: 'ok', text: "Text reminders are on. You'll get a confirmation text shortly." });
    } else {
      setStatus({ kind: 'error', text: "Couldn't save. Try again." });
    }
  }

  async function handleTest(): Promise<void> {
    setStatus(null);
    setBusy(true);
    try {
      const session = await supabase.auth.getSession();
      const token = session.data.session?.access_token;
      const response = await fetch('/api/sendTestNotification', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({ channel: 'sms' }),
      });
      const body = (await response.json().catch(() => ({}))) as { error?: string };
      setStatus(
        response.ok
          ? { kind: 'ok', text: 'Sent. It should arrive within a minute.' }
          : { kind: 'error', text: body.error ?? 'Test failed. Try again.' },
      );
    } catch {
      setStatus({ kind: 'error', text: 'Test failed. Check your connection.' });
    } finally {
      setBusy(false);
    }
  }

  async function handleTurnOff(): Promise<void> {
    if (!savedPhone) return;
    setStatus(null);
    if (await save(false, savedPhone)) {
      setSavedPhone(null);
      setStatus({ kind: 'ok', text: 'Text reminders are off.' });
    } else {
      setStatus({ kind: 'error', text: "Couldn't save. Try again." });
    }
  }

  return (
    <section className="settings-card">
      <h2 className="settings-card-title">Text reminders</h2>
      {savedPhone ? (
        <>
          <p className="settings-note">
            Van Training texts your daily water, calorie and macro targets to {formatPhone(savedPhone)}, up to 4
            messages a day. Reply STOP to any text to opt out, or HELP for help.
          </p>
          <button type="button" className="settings-btn" onClick={() => void handleTest()} disabled={busy}>
            Send test text
          </button>
          <button type="button" className="settings-btn" onClick={() => void handleTurnOff()} disabled={busy}>
            Turn off text reminders
          </button>
        </>
      ) : (
        <form className="sms-form" onSubmit={(e) => void handleSubmit(e)}>
          <p className="settings-note">
            Get your daily water, calorie and macro targets by text, with check-ins through the day.
          </p>
          <label className="input-label">
            Mobile number
            <input
              className="input-field"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              placeholder="(555) 123-4567"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              disabled={busy}
            />
          </label>
          <label className="sms-consent">
            <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} disabled={busy} />
            <span>
              I agree to receive recurring automated text reminders from Van Training at this number, up to 4 messages
              per day. Consent is not a condition of using the app. Message and data rates may apply. Reply STOP to opt
              out, HELP for help. See our <Link to="/terms">Terms</Link> and <Link to="/privacy">Privacy Policy</Link>.
            </span>
          </label>
          <button type="submit" className="settings-btn" disabled={busy}>
            Turn on text reminders
          </button>
        </form>
      )}
      {status && <p className={`settings-status settings-status--${status.kind}`}>{status.text}</p>}
    </section>
  );
}

export default SmsSettings;
