import { useState } from 'react';
import type { User } from '@supabase/supabase-js';
import { Navigate, useLocation, useParams } from 'react-router-dom';
import ConnectSplitPicker from '../components/ConnectSplitPicker';
import { useConnectSplits } from '../hooks/useConnectSplits';
import { appReturnUrl, CONNECTABLE_APPS, isCodeChallenge, isConnectableApp } from '../lib/connectedApps';
import { postCoachJson } from '../utils/coachApi';
import { supabase } from '../utils/supabaseClient';

/** How long the button stays busy while the other app opens. */
const RETURN_MS = 5000;

/**
 * Opened by another app: sign in, pick the split you run (or make one), allow,
 * and back you go.
 */
function ConnectApp({ user }: { user: User | null }): React.JSX.Element {
  const { app } = useParams();
  const { pathname, search } = useLocation();
  const { data, failed } = useConnectSplits(user?.id ?? null);
  const [picked, setPicked] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isConnectableApp(app)) return <Navigate to="/" replace />;

  const { name, logo, reads, never } = CONNECTABLE_APPS[app];
  const params = new URLSearchParams(search);
  const state = params.get('state') ?? '';
  const codeChallenge = params.get('code_challenge');
  const here = pathname + search;

  if (!user) return <Navigate to={`/login?next=${encodeURIComponent(here)}`} replace />;

  if (!state || !isCodeChallenge(codeChallenge)) {
    return (
      <div className="page">
        <div className="auth-card connect-app">
          <h1>Connect {name}</h1>
          <p>Start from {name}: choose Van Training there, and it brings you back here.</p>
        </div>
      </div>
    );
  }

  // Just made one? Then that is the one.
  const splits = data?.splits ?? [];
  const wanted = picked ?? params.get('split');
  const selected = splits.find((split) => split.id === wanted)?.id ?? data?.current ?? null;

  async function handleAllow(): Promise<void> {
    if (!isConnectableApp(app) || !selected) return;
    setError(null);
    setBusy(true);
    const result = await postCoachJson<{ code: string }>('/api/connectedApps', {
      action: 'allow',
      app,
      codeChallenge,
      splitId: selected,
    });
    if (!result.ok) {
      setBusy(false);
      setError(result.error);
      return;
    }
    window.location.assign(appReturnUrl(app, state, { code: result.data.code }));
    // Still here after a while: the app did not open, so it can be tried again.
    window.setTimeout(() => setBusy(false), RETURN_MS);
  }

  return (
    <div className="page">
      <div className="auth-card connect-app">
        <div className="connect-app-logos" aria-hidden>
          <img src="/icons/icon-192.png" alt="" />
          <span>+</span>
          <img src={logo} alt="" />
        </div>
        <h1>Connect to {name}</h1>
        <p>So your food follows what you lift.</p>

        {failed && <p className="auth-error" role="alert">Couldn&rsquo;t load your splits. Reload this page to try again.</p>}
        {!data && !failed && (
          <div className="connect-app-loading" role="status">
            <span className="app-splash-bar" aria-hidden />
            Loading your splits…
          </div>
        )}
        {data && (
          <ConnectSplitPicker splits={splits} selected={selected} onSelect={setPicked} returnTo={here} disabled={busy} />
        )}

        {selected && (
          <>
            <h2>{name} will read</h2>
            <ul>
              {reads.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
            <p className="settings-note">{never} You can disconnect it in Settings at any time.</p>
            {error && <p className="auth-error" role="alert">{error}</p>}
            <button type="button" className="auth-submit-button" onClick={() => void handleAllow()} disabled={busy} aria-busy={busy}>
              {busy && <span className="button-spinner" aria-hidden />}
              {busy ? 'Connecting…' : 'Connect'}
            </button>
          </>
        )}
        <button
          type="button"
          className="settings-btn connect-app-second"
          onClick={() => window.location.assign(appReturnUrl(app, state, { error: 'cancelled' }))}
          disabled={busy}
        >
          Cancel
        </button>
        <p className="auth-footer-link">
          Signed in as {user.email}.{' '}
          <button type="button" className="settings-link-btn" onClick={() => void supabase.auth.signOut()} disabled={busy}>
            Not you?
          </button>
        </p>
      </div>
    </div>
  );
}

export default ConnectApp;
