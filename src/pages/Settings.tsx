import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import AccountSettings from '../components/AccountSettings';
import BottomNav from '../components/BottomNav';
import ConnectedApps from '../components/ConnectedApps';
import NotificationSettings from '../components/NotificationSettings';
import DeliveryLog from '../components/DeliveryLog';
import NutritionSettings from '../components/NutritionSettings';
import SmsSettings from '../components/SmsSettings';
import { supabase } from '../utils/supabaseClient';
import { isIos, isStandalone } from '../utils/push';

import { PROGRESSION_METHOD_INFO, toProgressionMethod } from '../lib/progressionMethods.js';

const ADMIN_EMAIL = 'timvancau@gmail.com';

interface SplitSummary {
  id: string;
  name: string;
  method: string | null;
  days: number;
}

function Settings(): React.JSX.Element {
  const navigate = useNavigate();
  const [userId, setUserId] = useState<string | null>(null);
  const [email, setEmail] = useState<string | null>(null);
  const standalone = isStandalone();
  const [splits, setSplits] = useState<SplitSummary[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const { data } = await supabase.auth.getSession();
      if (cancelled) return;
      setUserId(data.session?.user?.id ?? null);
      setEmail(data.session?.user?.email ?? null);
      const uid = data.session?.user?.id;
      if (!uid) {
        setSplits([]);
        return;
      }
      const result = await supabase
        .from('splits')
        .select('id, name, progression_method, workouts(id)')
        .eq('user_id', uid)
        .order('created_at', { ascending: true });
      if (cancelled) return;
      setSplits(
        ((result.data ?? []) as Array<{ id: string; name: string; progression_method: string | null; workouts: Array<{ id: string }> | null }>)
          .filter((row) => row.name.trim().toLowerCase() !== 'import split')
          .map((row) => ({ id: row.id, name: row.name, method: row.progression_method, days: row.workouts?.length ?? 0 })),
      );
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="page page--with-nav settings-page">
      <h1>Settings</h1>

      {userId && <NotificationSettings userId={userId} />}

      {userId && email === ADMIN_EMAIL && (
        <>
          <NutritionSettings userId={userId} />
          <SmsSettings userId={userId} />
        </>
      )}

      {userId && <DeliveryLog userId={userId} />}

      {!standalone && (
        <section className="settings-card">
          <h2 className="settings-card-title">Install as an app</h2>
          <p className="settings-note">
            {isIos()
              ? 'In Safari, tap Share, then "Add to Home Screen". Van Training opens full screen from your Home Screen, and that\'s also what makes reminders possible on iPhone.'
              : 'Open your browser menu and choose "Add to Home Screen" or "Install app" to run Van Training full screen.'}
          </p>
        </section>
      )}

      <section className="settings-card">
        <h2 className="settings-card-title">My splits</h2>
        <p className="settings-note">
          Change any split's days, exercises, sets and reps, or how it progresses. Edits only affect your copy.
        </p>
        {splits === null ? (
          <p className="settings-note">Loading…</p>
        ) : splits.length === 0 ? (
          <p className="settings-note">You don't have a split yet.</p>
        ) : (
          <ul className="settings-split-list">
            {splits.map((s) => (
              <li key={s.id}>
                <button type="button" className="settings-split-row" onClick={() => navigate(`/splits/${s.id}/edit`)}>
                  <span className="settings-split-name">{s.name}</span>
                  <span className="settings-split-meta">
                    {s.days} {s.days === 1 ? 'day' : 'days'} · {PROGRESSION_METHOD_INFO[toProgressionMethod(s.method)].name}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <button type="button" className="settings-btn" onClick={() => navigate('/splits/new')}>
          New split
        </button>
        {email === ADMIN_EMAIL && (
          <button type="button" className="settings-btn" onClick={() => navigate('/admin')}>
            Admin portal
          </button>
        )}
      </section>

      <section className="settings-card">
        <h2 className="settings-card-title">Historical data</h2>
        <p className="settings-note">Fix a typo in any set you've logged, from any exercise.</p>
        <button type="button" className="settings-btn" onClick={() => navigate('/settings/history')}>
          Edit logged sets
        </button>
      </section>

      {userId && <ConnectedApps />}

      <AccountSettings email={email} />

      <BottomNav />
    </div>
  );
}

export default Settings;
