import { useEffect, useState } from 'react';
import { CONNECTABLE_APPS, isConnectableApp, type ConnectableApp } from '../lib/connectedApps';
import { postCoachJson } from '../utils/coachApi';
import { supabase } from '../utils/supabaseClient';

interface LinkedApp {
  app: string;
  created_at: string;
}

async function loadLinkedApps(): Promise<ConnectableApp[]> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  const response = await fetch('/api/connectedApps', { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  if (!response.ok) throw new Error('could not load connected apps');
  const { apps } = (await response.json()) as { apps: LinkedApp[] };
  return apps.map((row) => row.app).filter(isConnectableApp);
}

/** Settings card: the apps that may read this account's training, each with a way to stop it. */
function ConnectedApps(): React.JSX.Element {
  const [linked, setLinked] = useState<ConnectableApp[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    loadLinkedApps()
      .then((apps) => {
        if (!cancelled) setLinked(apps);
      })
      .catch(() => {
        if (!cancelled) setMessage("Couldn't load your connected apps. Open Settings again to retry.");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function handleDisconnect(app: ConnectableApp): Promise<void> {
    setMessage(null);
    setBusy(true);
    const result = await postCoachJson<{ disconnected: boolean }>('/api/connectedApps', { action: 'disconnect', app });
    setBusy(false);
    if (!result.ok) {
      setMessage(result.error);
      return;
    }
    setLinked((current) => (current ?? []).filter((other) => other !== app));
    setMessage(`${CONNECTABLE_APPS[app].name} can no longer read your training. What it already has stays there.`);
  }

  return (
    <section className="settings-card">
      <h2 className="settings-card-title">Connected apps</h2>
      {linked?.length === 0 && (
        <p className="settings-note">None yet. In the KENSO app, open Settings, then Connections, to link your nutrition to your training.</p>
      )}
      {linked?.map((app) => (
        <div key={app}>
          <p className="settings-note">{CONNECTABLE_APPS[app].name} reads your split and the workouts you log.</p>
          <button type="button" className="settings-btn settings-btn--danger connected-app-btn" onClick={() => void handleDisconnect(app)} disabled={busy}>
            {busy ? 'Disconnecting…' : `Disconnect ${CONNECTABLE_APPS[app].name}`}
          </button>
        </div>
      ))}
      {message && <p className="settings-note" role="status">{message}</p>}
    </section>
  );
}

export default ConnectedApps;
