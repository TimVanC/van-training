import { useEffect, useState } from 'react';
import { supabase } from '../utils/supabaseClient';

interface LogRow {
  id: number;
  kind: string;
  channel: 'push' | 'sms' | 'none';
  status: 'sent' | 'failed' | 'skipped';
  detail: string | null;
  created_at: string;
}

const KIND_LABELS: Record<string, string> = {
  'workout-morning': 'Morning workout reminder',
  'workout-evening': 'Evening workout reminder',
  'nutrition-wake': 'Daily targets',
  'nutrition-midday': 'Midday check',
  'nutrition-afternoon': 'Afternoon check',
  'nutrition-evening': 'Last check',
  'sms-opt-in': 'Text sign-up confirmation',
  test: 'Test',
};

function outcome(row: LogRow): string {
  if (row.status === 'sent') return row.channel === 'sms' ? 'Sent by text' : 'Sent by push';
  if (row.status === 'skipped') return `Skipped: ${row.detail ?? 'not needed'}`;
  return `Not delivered. ${row.detail ?? ''}`.trim();
}

/** The last few things the app tried to send, so "did it go out?" has an answer. */
function DeliveryLog({ userId }: { userId: string }): React.JSX.Element {
  const [rows, setRows] = useState<LogRow[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const { data } = await supabase
        .from('notification_log')
        .select('id, kind, channel, status, detail, created_at')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(10);
      if (!cancelled) setRows((data ?? []) as LogRow[]);
    })();
    return () => {
      cancelled = true;
    };
  }, [userId]);

  return (
    <section className="settings-card">
      <h2 className="settings-card-title">Recent deliveries</h2>
      {rows === null ? (
        <p className="settings-note">Loading…</p>
      ) : rows.length === 0 ? (
        <p className="settings-note">Nothing has been sent yet.</p>
      ) : (
        <ul className="delivery-log">
          {rows.map((row) => (
            <li key={row.id} className={`delivery-log-row delivery-log-row--${row.status}`}>
              <div className="delivery-log-head">
                <span>{KIND_LABELS[row.kind] ?? row.kind}</span>
                <time dateTime={row.created_at}>
                  {new Date(row.created_at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
                </time>
              </div>
              <div className="delivery-log-outcome">{outcome(row)}</div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export default DeliveryLog;
