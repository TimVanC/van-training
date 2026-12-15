import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { loadPreferences } from '../utils/notificationSettings';
import { ensurePushSubscription, isStandalone } from '../utils/push';

/**
 * Runs on every app open: quietly re-registers this device for push if
 * reminders are on, and shows a banner when that is not possible so a dead
 * registration never goes unnoticed again.
 */
function PushHealthBanner({ userId }: { userId: string }): React.JSX.Element | null {
  const [broken, setBroken] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const location = useLocation();

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const prefs = await loadPreferences(userId);
      if (cancelled || !prefs.enabled) return;
      const health = await ensurePushSubscription(userId);
      // Only nag inside the installed app; a desktop tab is not where reminders are wanted.
      if (!cancelled && isStandalone() && (health === 'needs-permission' || health === 'error')) setBroken(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [userId]);

  if (!broken || dismissed || location.pathname === '/settings') return null;
  return (
    <div className="push-banner" role="alert">
      <span>Reminders aren't reaching this phone.</span>
      <Link to="/settings" onClick={() => setDismissed(true)}>
        Fix
      </Link>
      <button type="button" aria-label="Dismiss" onClick={() => setDismissed(true)}>
        ×
      </button>
    </div>
  );
}

export default PushHealthBanner;
