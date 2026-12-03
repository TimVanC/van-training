import { useEffect, useMemo, useState } from 'react';
import BottomNav from '../components/BottomNav';
import ProgressTabs from '../components/ProgressTabs';
import {
  GARMIN_FACTS,
  GARMIN_PROFILE,
  type CycleResult,
  type Mode,
  type SleepProfile,
  bedtimesForWake,
  clearProfile,
  formatClock,
  formatDuration,
  loadProfile,
  needGapMinutes,
  nextOccurrence,
  relativeDay,
  saveProfile,
  sanitizeProfile,
  toInputValue,
  wakeTimesForBed,
} from '../lib/sleep';

const MODES: { id: Mode; label: string }[] = [
  { id: 'wake-at', label: 'Wake up at' },
  { id: 'bed-at', label: 'In bed at' },
  { id: 'bed-now', label: 'Sleep now' },
];

const FIT_LABEL = { meets: 'Meets your need', close: 'Close', short: 'Short' } as const;

/** Minutes before the alarm to have the lights come on. */
const LIGHTS_LEAD_MINUTES = 5;

function ResultRow({
  r,
  mode,
  profile,
  now,
}: {
  r: CycleResult;
  mode: Mode;
  profile: SleepProfile;
  now: Date;
}): React.JSX.Element {
  const gap = needGapMinutes(r.sleepMinutes, profile);
  const day = relativeDay(r.time, now);
  const isAlarm = mode !== 'wake-at';
  return (
    <li className={`sleep-result sleep-result--${r.fit} ${r.recommended ? 'sleep-result--rec' : ''}`}>
      <div className="sleep-result-main">
        <span className="sleep-result-time">
          {formatClock(r.time)}
          {day && <span className="sleep-result-day"> {day}</span>}
        </span>
        <span className={`verdict-badge sleep-fit sleep-fit--${r.fit}`}>{FIT_LABEL[r.fit]}</span>
      </div>
      <div className="sleep-result-meta">
        <span>
          {r.cycles} cycles · {formatDuration(r.sleepMinutes)} asleep
          {gap !== 0 && (
            <span className="sleep-result-gap">
              {' '}
              ({gap > 0 ? '+' : '−'}
              {formatDuration(Math.abs(gap))} vs need)
            </span>
          )}
        </span>
        <span className="sleep-result-std" title="What Sleepytime's 90-minute, 14-minute rule would say">
          Sleepytime: {formatClock(r.standardTime)}
        </span>
      </div>
      {r.recommended && isAlarm && (
        <p className="sleep-result-tip">
          Recommended. Lights on at{' '}
          <strong>{formatClock(new Date(r.time.getTime() - LIGHTS_LEAD_MINUTES * 60_000))}</strong>, feet on the
          floor at the alarm, and stay up 20 minutes before judging how you feel.
        </p>
      )}
      {r.recommended && !isAlarm && (
        <p className="sleep-result-tip">
          Recommended. Lights out by <strong>{formatClock(r.time)}</strong>; screens off from{' '}
          <strong>{formatClock(new Date(r.time.getTime() - 60 * 60_000))}</strong>.
        </p>
      )}
    </li>
  );
}

function NumberField({
  label,
  value,
  unit,
  onChange,
  min,
  max,
}: {
  label: string;
  value: number;
  unit: string;
  onChange: (v: number) => void;
  min: number;
  max: number;
}): React.JSX.Element {
  return (
    <label className="sleep-field">
      <span className="sleep-field-label">{label}</span>
      <span className="sleep-field-input">
        <input
          type="number"
          inputMode="numeric"
          min={min}
          max={max}
          value={value}
          onChange={(e) => onChange(Number(e.target.value))}
        />
        <span className="sleep-field-unit">{unit}</span>
      </span>
    </label>
  );
}

function SleepCalculator(): React.JSX.Element {
  const [mode, setMode] = useState<Mode>('bed-now');
  const [now, setNow] = useState(() => new Date());
  const [timeValue, setTimeValue] = useState(() => toInputValue(new Date()));
  const [profile, setProfile] = useState<SleepProfile>(() => loadProfile());
  const [showNumbers, setShowNumbers] = useState(false);

  // "Sleep now" follows the clock, so the list stays right while the page is open.
  useEffect(() => {
    if (mode !== 'bed-now') return;
    const id = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(id);
  }, [mode]);

  // Default the picker sensibly when switching modes: a wake time to your usual
  // alarm neighbourhood, a bedtime to right now.
  function switchMode(next: Mode): void {
    setMode(next);
    const current = new Date();
    setNow(current);
    if (next === 'wake-at') setTimeValue('09:30');
    else setTimeValue(toInputValue(current));
  }

  function updateProfile(patch: Partial<SleepProfile>): void {
    const next = { ...profile, ...patch };
    setProfile(next);
    saveProfile(sanitizeProfile(next));
  }

  const anchor = useMemo(() => (mode === 'bed-now' ? now : nextOccurrence(timeValue, now)), [mode, now, timeValue]);
  const safeProfile = useMemo(() => sanitizeProfile(profile), [profile]);
  const results = useMemo(
    () => (mode === 'wake-at' ? bedtimesForWake(anchor, safeProfile) : wakeTimesForBed(anchor, safeProfile)),
    [mode, anchor, safeProfile],
  );

  const isCustom = JSON.stringify(safeProfile) !== JSON.stringify(GARMIN_PROFILE);

  return (
    <div className="page page--with-nav sleep-page">
      <h1>Sleep</h1>
      <ProgressTabs />

      <section className="dash-card sleep-card">
        <div className="analytics-range-pills sleep-modes" role="tablist" aria-label="Calculator mode">
          {MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              role="tab"
              aria-selected={mode === m.id}
              className={`range-pill ${mode === m.id ? 'range-pill--active' : ''}`}
              onClick={() => switchMode(m.id)}
            >
              {m.label}
            </button>
          ))}
        </div>

        {mode === 'bed-now' ? (
          <p className="sleep-lead">
            Lights out <strong>now</strong> ({formatClock(now)}). Set the alarm for one of these:
          </p>
        ) : (
          <div className="sleep-input-row">
            <label className="sleep-lead" htmlFor="sleep-time">
              {mode === 'wake-at' ? 'I have to wake up at' : 'Lights out at'}
            </label>
            <input
              id="sleep-time"
              className="sleep-time-input"
              type="time"
              value={timeValue}
              onChange={(e) => e.target.value && setTimeValue(e.target.value)}
            />
          </div>
        )}
        {mode === 'wake-at' && <p className="sleep-sub">Be in bed, lights out, at one of these:</p>}
        {mode === 'bed-at' && <p className="sleep-sub">Set the alarm for one of these:</p>}

        <ol className="sleep-results">
          {results.map((r) => (
            <ResultRow key={r.cycles} r={r} mode={mode} profile={safeProfile} now={now} />
          ))}
        </ol>

        <p className="sleep-footnote">
          Each option = {safeProfile.fallAsleepMinutes} min to fall asleep + whole {safeProfile.cycleMinutes}-min cycles +{' '}
          {safeProfile.awakeMinutes} min you typically spend awake overnight. Your need is{' '}
          {formatDuration(safeProfile.sleepNeedMinutes)}. Sleepytime uses 14 + 90-min cycles and ignores the rest.
        </p>
      </section>

      <section className="dash-card sleep-card">
        <button
          type="button"
          className="sleep-numbers-toggle"
          aria-expanded={showNumbers}
          onClick={() => setShowNumbers((v) => !v)}
        >
          <span className="settings-card-title">Your numbers</span>
          <span className="sleep-numbers-hint">{isCustom ? 'custom' : 'from Garmin'} {showNumbers ? '▴' : '▾'}</span>
        </button>
        {showNumbers && (
          <div className="sleep-numbers">
            <NumberField label="Cycle length" unit="min" min={60} max={120} value={profile.cycleMinutes}
              onChange={(v) => updateProfile({ cycleMinutes: v })} />
            <NumberField label="Time to fall asleep" unit="min" min={0} max={90} value={profile.fallAsleepMinutes}
              onChange={(v) => updateProfile({ fallAsleepMinutes: v })} />
            <NumberField label="Awake during the night" unit="min" min={0} max={120} value={profile.awakeMinutes}
              onChange={(v) => updateProfile({ awakeMinutes: v })} />
            <NumberField label="Sleep need" unit="min" min={240} max={720} value={profile.sleepNeedMinutes}
              onChange={(v) => updateProfile({ sleepNeedMinutes: v })} />
            <p className="settings-note">
              Garmin's Personal API doesn't share the stage-by-stage timeline, so cycle length can't be measured yet and
              stays at the 90-minute standard. Awake time and sleep need are your Garmin medians.
            </p>
            {isCustom && (
              <button
                type="button"
                className="settings-btn"
                onClick={() => {
                  clearProfile();
                  setProfile(GARMIN_PROFILE);
                }}
              >
                Reset to Garmin numbers
              </button>
            )}
          </div>
        )}
      </section>

      <section className="dash-card sleep-card sleep-facts">
        <h2 className="settings-card-title">From your Garmin</h2>
        <p className="settings-note">
          {GARMIN_FACTS.nights} nights through {GARMIN_FACTS.asOf}.
        </p>
        <dl className="sleep-facts-grid">
          <div><dt>Avg sleep</dt><dd>{formatDuration(GARMIN_FACTS.avgSleepMinutes)}</dd></div>
          <div><dt>Sleep need</dt><dd>{formatDuration(GARMIN_PROFILE.sleepNeedMinutes)}</dd></div>
          <div><dt>Avg score</dt><dd>{GARMIN_FACTS.avgScore}</dd></div>
          <div><dt>Typical bedtime</dt><dd>{GARMIN_FACTS.typicalBedtime}</dd></div>
          <div><dt>Typical wake</dt><dd>{GARMIN_FACTS.typicalWake}</dd></div>
          <div><dt>REM / deep</dt><dd>{GARMIN_FACTS.remPercent}% / {GARMIN_FACTS.deepPercent}%</dd></div>
        </dl>
        <p className="settings-note">
          Nights in bed before 1 AM averaged 8h 12m and a score of 80; after 3 AM, 6h 26m and 69. Wake time barely
          moves with bedtime, so a later night is simply a shorter one.
        </p>
      </section>

      <BottomNav />
    </div>
  );
}

export default SleepCalculator;
