import { useEffect, useState } from 'react';
import { DEFAULT_PLAN, buildCheckins, checkinMessage, formatClock, type NutritionPlan } from '../lib/nutrition.js';
import { browserTimezone } from '../utils/notificationSettings';
import { supabase } from '../utils/supabaseClient';

interface Row {
  enabled: boolean;
  calories: number;
  protein: number;
  carbs: number | null;
  fat: number | null;
  water_oz: number;
  wake_time: string;
  bed_time: string;
}

interface Status {
  kind: 'ok' | 'error';
  text: string;
}

/** Number input value → positive integer, or null when blank/invalid. */
function toInt(value: string): number | null {
  const n = Math.round(Number(value));
  return value.trim() !== '' && Number.isFinite(n) && n > 0 ? n : null;
}

/**
 * Daily water, calorie and macro targets, and the four check-ins built from
 * them. Check-ins go out by text when text reminders are on, otherwise by push.
 */
function NutritionSettings({ userId }: { userId: string }): React.JSX.Element {
  const [enabled, setEnabled] = useState(false);
  const [plan, setPlan] = useState<NutritionPlan>(DEFAULT_PLAN);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<Status | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const { data } = await supabase
        .from('nutrition_settings')
        .select('enabled, calories, protein, carbs, fat, water_oz, wake_time, bed_time')
        .eq('user_id', userId)
        .maybeSingle();
      if (cancelled) return;
      if (data) {
        const row = data as Row;
        setEnabled(row.enabled);
        setPlan({
          calories: row.calories,
          protein: row.protein,
          carbs: row.carbs,
          fat: row.fat,
          waterOz: row.water_oz,
          wakeTime: row.wake_time.slice(0, 5),
          bedTime: row.bed_time.slice(0, 5),
        });
      }
      setLoaded(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [userId]);

  async function save(nextEnabled: boolean, nextPlan: NutritionPlan): Promise<void> {
    setBusy(true);
    setStatus(null);
    const { error } = await supabase.from('nutrition_settings').upsert(
      {
        user_id: userId,
        enabled: nextEnabled,
        calories: nextPlan.calories,
        protein: nextPlan.protein,
        carbs: nextPlan.carbs,
        fat: nextPlan.fat,
        water_oz: nextPlan.waterOz,
        wake_time: nextPlan.wakeTime,
        bed_time: nextPlan.bedTime,
        timezone: browserTimezone(),
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'user_id' },
    );
    setBusy(false);
    if (error) {
      setStatus({ kind: 'error', text: "Couldn't save. Try again." });
      return;
    }
    setEnabled(nextEnabled);
    setStatus({ kind: 'ok', text: nextEnabled ? 'Saved. Check-ins are on.' : 'Saved. Check-ins are off.' });
  }

  function numberField(label: string, key: 'calories' | 'protein' | 'carbs' | 'fat' | 'waterOz', unit: string, optional = false) {
    return (
      <label className="input-label nutrition-field">
        {label}
        <span className="nutrition-input">
          <input
            className="input-field"
            type="number"
            inputMode="numeric"
            min={1}
            placeholder={optional ? 'optional' : undefined}
            value={plan[key] ?? ''}
            onChange={(e) => {
              const value = toInt(e.target.value);
              if (value === null && !optional) return;
              setPlan({ ...plan, [key]: value });
            }}
          />
          <span className="nutrition-unit">{unit}</span>
        </span>
      </label>
    );
  }

  const checkins = buildCheckins(plan);

  return (
    <section className="settings-card">
      <h2 className="settings-card-title">Daily targets</h2>
      <div className="settings-row">
        <div>
          <div className="settings-row-label">Daily check-ins</div>
          <div className="settings-row-sub">Four a day: your targets on waking, then where you should be.</div>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={enabled}
          aria-label="Daily check-ins"
          className={`switch ${enabled ? 'switch--on' : ''}`}
          disabled={!loaded || busy}
          onClick={() => void save(!enabled, plan)}
        >
          <span className="switch-knob" />
        </button>
      </div>

      <div className="nutrition-grid">
        {numberField('Calories', 'calories', 'cal')}
        {numberField('Protein', 'protein', 'g')}
        {numberField('Carbs', 'carbs', 'g', true)}
        {numberField('Fat', 'fat', 'g', true)}
        {numberField('Water', 'waterOz', 'oz')}
      </div>

      <div className="settings-row">
        <div className="settings-row-label">Wake up</div>
        <input
          type="time"
          className="time-input"
          value={plan.wakeTime}
          aria-label="Wake time"
          onChange={(e) => setPlan({ ...plan, wakeTime: e.target.value || plan.wakeTime })}
        />
      </div>
      <div className="settings-row">
        <div className="settings-row-label">Bedtime</div>
        <input
          type="time"
          className="time-input"
          value={plan.bedTime}
          aria-label="Bedtime"
          onChange={(e) => setPlan({ ...plan, bedTime: e.target.value || plan.bedTime })}
        />
      </div>

      <button type="button" className="settings-btn" disabled={!loaded || busy} onClick={() => void save(enabled, plan)}>
        {busy ? 'Saving…' : 'Save targets'}
      </button>

      <div className="settings-row settings-row--stack">
        <div className="settings-row-label">What you'll get</div>
        <ul className="nutrition-preview">
          {checkins.map((checkin) => {
            const message = checkinMessage(checkin, plan);
            return (
              <li key={checkin.id}>
                <span className="nutrition-preview-time">{formatClock(checkin.minutes)}</span>
                <span>
                  <strong>{message.title}.</strong> {message.body}
                </span>
              </li>
            );
          })}
        </ul>
        <p className="settings-note">
          Sent by text when text reminders are on, otherwise as a push notification. The first and last also mention
          your workout if you haven't logged one.
        </p>
      </div>

      {status && <p className={`settings-status settings-status--${status.kind}`}>{status.text}</p>}
    </section>
  );
}

export default NutritionSettings;
