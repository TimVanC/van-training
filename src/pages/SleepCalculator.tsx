import { useEffect, useMemo, useState } from 'react';
import BottomNav from '../components/BottomNav';
import {
  GARMIN_FACTS,
  type CycleResult,
  type Mode,
  type SleepProfile,
  type SleepSource,
  baseProfile,
  bedtimesForWake,
  clearProfile,
  formatClock,
  formatDuration,
  isSameProfile,
  loadProfile,
  needGapMinutes,
  nextOccurrence,
  relativeDay,
  saveProfile,
  sanitizeProfile,
  toInputValue,
  wakeTimesForBed,
} from '../lib/sleep';
import { supabase } from '../utils/supabaseClient';

/** Accounts whose Garmin data has been pulled into garmin_daily_raw (single-user for now). */
const GARMIN_SYNCED_EMAILS = ['timvancau@gmail.com'];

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
  showStandard,
}: {
  r: CycleResult;
  mode: Mode;
  profile: SleepProfile;
  now: Date;
  showStandard: boolean;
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
        {showStandard && (
          <span className="sleep-result-std" title="What Sleepytime's 90-minute, 14-minute rule would say">
            Sleepytime: {formatClock(r.standardTime)}
          </span>
        )}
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

type Provider = 'garmin' | 'apple';

/** Options for pulling a user's own numbers in. Neither link is live yet. */
function ConnectCard(): React.JSX.Element {
  const [pending, setPending] = useState<Provider | null>(null);
  return (
    <section className="dash-card sleep-card">
      <h2 className="settings-card-title">Use your own numbers</h2>
      <p className="settings-note">
        Connect a sleep tracker and this page swaps the averages for your real sleep need, how long you're awake
        overnight, and your usual bed and wake times.
      </p>
      <div className="sleep-connect-row">
        <button type="button" className="settings-btn sleep-connect-btn" onClick={() => setPending('garmin')}>
          <span className="sleep-connect-name">Garmin Connect</span>
          <span className="sleep-connect-sub">Any Garmin watch</span>
        </button>
        <button type="button" className="settings-btn sleep-connect-btn" onClick={() => setPending('apple')}>
          <span className="sleep-connect-name">Apple Health</span>
          <span className="sleep-connect-sub">Apple Watch, Oura, Whoop</span>
        </button>
      </div>
      {pending && (
        <p className="sleep-connect-pending" role="status">
          {pending === 'garmin' ? 'Garmin' : 'Apple Health'} sync isn't switched on for new accounts yet. Until it is, open
          "Your numbers" below and type in what your watch app shows for sleep need and time awake.
        </p>
      )}
    </section>
  );
}

/** The rule of thumb Sleepytime is built on, for people without their own data. */
function HowItWorksCard(): React.JSX.Element {
  return (
    <section className="dash-card sleep-card">
      <h2 className="settings-card-title">How this works</h2>
      <ul className="sleep-how-list">
        <li>
          <strong>Sleep runs in cycles of about 90 minutes</strong>, light sleep into deep sleep and back out through
          REM. An alarm at the end of a cycle feels like a natural wake-up; one in the middle feels like being hit by a
          truck, even after plenty of hours.
        </li>
        <li>
          <strong>The average adult takes about 14 minutes to fall asleep</strong>, so every option here starts the
          clock 14 minutes after lights out.
        </li>
        <li>
          <strong>Aim for 5 or 6 cycles</strong>, which is 7½ to 9 hours of actual sleep. Four is a short night; three
          is for emergencies only.
        </li>
        <li>
          <strong>The same cycle count works in both directions.</strong> Pick the alarm and get bedtimes, or pick the
          bedtime and get alarms.
        </li>
      </ul>
    </section>
  );
}

export function SleepCalculatorView({ source }: { source: SleepSource }): React.JSX.Element {
  const base = baseProfile(source);
  const [mode, setMode] = useState<Mode>('bed-now');
  const [now, setNow] = useState(() => new Date());
  const [timeValue, setTimeValue] = useState(() => toInputValue(new Date()));
  const [profile, setProfile] = useState<SleepProfile>(() => loadProfile(source));
  const [showNumbers, setShowNumbers] = useState(false);

  // Re-read stored tweaks if the source resolves after first paint.
  useEffect(() => {
    setProfile(loadProfile(source));
  }, [source]);

  // "Sleep now" follows the clock, so the list stays right while the page is open.
  useEffect(() => {
    if (mode !== 'bed-now') return;
    const id = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(id);
  }, [mode]);

  // Default the picker sensibly when switching modes: a wake time to a usual
  // alarm neighbourhood, a bedtime to right now.
  function switchMode(next: Mode): void {
    setMode(next);
    const current = new Date();
    setNow(current);
    if (next === 'wake-at') setTimeValue(source === 'garmin' ? '09:30' : '07:00');
    else setTimeValue(toInputValue(current));
  }

  function updateProfile(patch: Partial<SleepProfile>): void {
    const next = { ...profile, ...patch };
    setProfile(next);
    saveProfile(sanitizeProfile(next, base), source);
  }

  const anchor = useMemo(() => (mode === 'bed-now' ? now : nextOccurrence(timeValue, now)), [mode, now, timeValue]);
  const safeProfile = useMemo(() => sanitizeProfile(profile, base), [profile, base]);
  const results = useMemo(
    () => (mode === 'wake-at' ? bedtimesForWake(anchor, safeProfile) : wakeTimesForBed(anchor, safeProfile)),
    [mode, anchor, safeProfile],
  );

  const isCustom = !isSameProfile(safeProfile, base);
  const synced = source === 'garmin';
  // The Sleepytime column only earns its space when the personal numbers differ from it.
  const showStandard = synced || isCustom;

  return (
    <div className="page page--with-nav sleep-page">
      <h1>Sleep</h1>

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
            <ResultRow key={r.cycles} r={r} mode={mode} profile={safeProfile} now={now} showStandard={showStandard} />
          ))}
        </ol>

        <p className="sleep-footnote">
          Each option = {safeProfile.fallAsleepMinutes} min to fall asleep + whole {safeProfile.cycleMinutes}-min cycles
          {safeProfile.awakeMinutes > 0 && <> + {safeProfile.awakeMinutes} min {synced ? 'you typically spend' : ''} awake overnight</>}.
          {' '}
          {synced ? 'Your need' : 'Target'} is {formatDuration(safeProfile.sleepNeedMinutes)}.
          {showStandard && ' Sleepytime uses 14 + 90-min cycles and ignores the rest.'}
        </p>
      </section>

      {!synced && <ConnectCard />}

      <section className="dash-card sleep-card">
        <button
          type="button"
          className="sleep-numbers-toggle"
          aria-expanded={showNumbers}
          onClick={() => setShowNumbers((v) => !v)}
        >
          <span className="settings-card-title">Your numbers</span>
          <span className="sleep-numbers-hint">
            {isCustom ? 'custom' : synced ? 'from Garmin' : 'averages'} {showNumbers ? '▴' : '▾'}
          </span>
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
              {synced
                ? "Garmin's Personal API doesn't share the stage-by-stage timeline, so cycle length can't be measured yet and stays at the 90-minute standard. Awake time and sleep need are your Garmin medians."
                : 'These are population averages. If your watch app shows a sleep need or typical awake time, type them in and the options above update.'}
            </p>
            {isCustom && (
              <button
                type="button"
                className="settings-btn"
                onClick={() => {
                  clearProfile(source);
                  setProfile(base);
                }}
              >
                {synced ? 'Reset to Garmin numbers' : 'Reset to averages'}
              </button>
            )}
          </div>
        )}
      </section>

      {synced ? (
        <section className="dash-card sleep-card sleep-facts">
          <h2 className="settings-card-title">From your Garmin</h2>
          <p className="settings-note">
            {GARMIN_FACTS.nights} nights through {GARMIN_FACTS.asOf}.
          </p>
          <dl className="sleep-facts-grid">
            <div><dt>Avg sleep</dt><dd>{formatDuration(GARMIN_FACTS.avgSleepMinutes)}</dd></div>
            <div><dt>Sleep need</dt><dd>{formatDuration(base.sleepNeedMinutes)}</dd></div>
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
      ) : (
        <HowItWorksCard />
      )}

      <BottomNav />
    </div>
  );
}

/** Route component: picks the data source from the signed-in account. */
function SleepCalculator(): React.JSX.Element {
  const [source, setSource] = useState<SleepSource>('none');
  useEffect(() => {
    let cancelled = false;
    void supabase.auth.getSession().then(({ data }) => {
      if (cancelled) return;
      const email = data.session?.user?.email?.toLowerCase() ?? '';
      setSource(GARMIN_SYNCED_EMAILS.includes(email) ? 'garmin' : 'none');
    });
    return () => {
      cancelled = true;
    };
  }, []);
  return <SleepCalculatorView source={source} />;
}

export default SleepCalculator;
