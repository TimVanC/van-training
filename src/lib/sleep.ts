/**
 * Personal sleep-cycle calculator (a Sleepytime-style tool tuned to Tim's Garmin data).
 *
 * Sleepytime assumes 90-minute cycles and 14 minutes to fall asleep. Garmin's
 * Personal API doesn't expose the stage timeline, so cycle length can't be
 * measured and stays at 90; what the data does add is the typical time spent
 * awake during the night (median 18 min over 264 nights) and Garmin's own
 * sleep-need estimate (median 8h20m), which Sleepytime ignores.
 */

export interface SleepProfile {
  /** Length of one sleep cycle, minutes. */
  cycleMinutes: number;
  /** Time from lights-out to falling asleep, minutes. */
  fallAsleepMinutes: number;
  /** Typical awake time during the night, minutes (Garmin median). */
  awakeMinutes: number;
  /** Sleep needed per night, minutes (Garmin sleep need). */
  sleepNeedMinutes: number;
}

/** Sleepytime's assumptions, used for the side-by-side column. */
export const STANDARD_PROFILE: SleepProfile = {
  cycleMinutes: 90,
  fallAsleepMinutes: 14,
  awakeMinutes: 0,
  sleepNeedMinutes: 8 * 60,
};

/** Tim's numbers from 264 Garmin nights, 2026-02-23 to 2026-12-02. */
export const GARMIN_PROFILE: SleepProfile = {
  cycleMinutes: 90,
  fallAsleepMinutes: 14,
  awakeMinutes: 18,
  sleepNeedMinutes: 500,
};

/** Headline facts from the same Garmin pull, shown for context. */
export const GARMIN_FACTS = {
  asOf: '2026-12-02',
  nights: 264,
  avgSleepMinutes: 416,
  avgScore: 73,
  typicalBedtime: '2:50 AM',
  typicalWake: '10:15 AM',
  remPercent: 14,
  deepPercent: 22,
} as const;

export const CYCLE_OPTIONS = [3, 4, 5, 6] as const;

export type Mode = 'wake-at' | 'bed-at' | 'bed-now';

export type Fit = 'meets' | 'close' | 'short';

export interface CycleResult {
  cycles: number;
  /** Alarm time (bed-at modes) or lights-out time (wake-at mode). */
  time: Date;
  /** The same answer under Sleepytime's assumptions. */
  standardTime: Date;
  /** Minutes actually asleep: cycles × cycle length. */
  sleepMinutes: number;
  fit: Fit;
  recommended: boolean;
}

const MS = 60_000;

/** Total time in bed for `cycles` cycles under a profile. */
export function timeInBedMinutes(cycles: number, p: SleepProfile): number {
  return p.fallAsleepMinutes + cycles * p.cycleMinutes + p.awakeMinutes;
}

export function fitFor(sleepMinutes: number, p: SleepProfile): Fit {
  if (sleepMinutes >= p.sleepNeedMinutes) return 'meets';
  if (sleepMinutes >= p.sleepNeedMinutes - 60) return 'close';
  return 'short';
}

/** Earliest option that meets the need; otherwise the longest one. */
function pickRecommended(results: Omit<CycleResult, 'recommended'>[]): number {
  const meets = results.filter((r) => r.fit === 'meets');
  if (meets.length > 0) {
    return meets.reduce((best, r) => (r.sleepMinutes < best.sleepMinutes ? r : best)).cycles;
  }
  return results.reduce((best, r) => (r.sleepMinutes > best.sleepMinutes ? r : best)).cycles;
}

/**
 * Lights-out times for a wanted alarm. Results are sorted by bedtime (earliest
 * first), which is also most-sleep first.
 */
export function bedtimesForWake(wake: Date, p: SleepProfile): CycleResult[] {
  const rows = CYCLE_OPTIONS.map((cycles) => ({
    cycles,
    time: new Date(wake.getTime() - timeInBedMinutes(cycles, p) * MS),
    standardTime: new Date(wake.getTime() - timeInBedMinutes(cycles, STANDARD_PROFILE) * MS),
    sleepMinutes: cycles * p.cycleMinutes,
    fit: fitFor(cycles * p.cycleMinutes, p),
  }));
  const rec = pickRecommended(rows);
  return rows
    .map((r) => ({ ...r, recommended: r.cycles === rec }))
    .sort((a, b) => a.time.getTime() - b.time.getTime());
}

/** Alarm times for a given lights-out moment, earliest first. */
export function wakeTimesForBed(bed: Date, p: SleepProfile): CycleResult[] {
  const rows = CYCLE_OPTIONS.map((cycles) => ({
    cycles,
    time: new Date(bed.getTime() + timeInBedMinutes(cycles, p) * MS),
    standardTime: new Date(bed.getTime() + timeInBedMinutes(cycles, STANDARD_PROFILE) * MS),
    sleepMinutes: cycles * p.cycleMinutes,
    fit: fitFor(cycles * p.cycleMinutes, p),
  }));
  const rec = pickRecommended(rows);
  return rows
    .map((r) => ({ ...r, recommended: r.cycles === rec }))
    .sort((a, b) => a.time.getTime() - b.time.getTime());
}

/** Minutes a sleep length falls short of (negative) or exceeds the need. */
export function needGapMinutes(sleepMinutes: number, p: SleepProfile): number {
  return sleepMinutes - p.sleepNeedMinutes;
}

/**
 * Resolve an "HH:MM" clock value to the next occurrence of that time at or
 * after `now` (a wake time typed at 2 AM for 10:45 means later today; typed
 * at noon it means tomorrow).
 */
export function nextOccurrence(hhmm: string, now: Date): Date {
  const [h, m] = hhmm.split(':').map(Number);
  const d = new Date(now);
  d.setHours(h, m, 0, 0);
  if (d.getTime() < now.getTime()) d.setDate(d.getDate() + 1);
  return d;
}

export function formatClock(d: Date): string {
  return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

/** "HH:MM" for an <input type="time"> value. */
export function toInputValue(d: Date): string {
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function formatDuration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  if (h === 0) return `${m}m`;
  return m === 0 ? `${h}h` : `${h}h ${String(m).padStart(2, '0')}m`;
}

/** Day label relative to now ("today", "tomorrow"), or '' when same day. */
export function relativeDay(d: Date, now: Date): string {
  const a = new Date(now); a.setHours(0, 0, 0, 0);
  const b = new Date(d); b.setHours(0, 0, 0, 0);
  const diff = Math.round((b.getTime() - a.getTime()) / 86_400_000);
  if (diff === 0) return '';
  if (diff === 1) return 'tomorrow';
  if (diff === -1) return 'yesterday';
  return d.toLocaleDateString([], { weekday: 'short' });
}

const STORAGE_KEY = 'van_training_sleep_profile';

/** Where a user's personal numbers come from. */
export type SleepSource = 'garmin' | 'none';

export function baseProfile(source: SleepSource): SleepProfile {
  return source === 'garmin' ? GARMIN_PROFILE : STANDARD_PROFILE;
}

export function loadProfile(source: SleepSource): SleepProfile {
  const base = baseProfile(source);
  try {
    const raw = localStorage.getItem(`${STORAGE_KEY}:${source}`);
    if (!raw) return base;
    const parsed = JSON.parse(raw) as Partial<SleepProfile>;
    return sanitizeProfile({ ...base, ...parsed }, base);
  } catch {
    return base;
  }
}

export function saveProfile(p: SleepProfile, source: SleepSource): void {
  try {
    localStorage.setItem(`${STORAGE_KEY}:${source}`, JSON.stringify(sanitizeProfile(p, baseProfile(source))));
  } catch {
    // Storage unavailable: the page still works for this visit.
  }
}

export function clearProfile(source: SleepSource): void {
  try {
    localStorage.removeItem(`${STORAGE_KEY}:${source}`);
  } catch {
    // ignore
  }
}

/** Clamp to sane ranges so a typo can't produce a 0-minute cycle. */
export function sanitizeProfile(p: SleepProfile, base: SleepProfile = GARMIN_PROFILE): SleepProfile {
  const clamp = (v: number, lo: number, hi: number, fallback: number) =>
    Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : fallback;
  return {
    cycleMinutes: clamp(p.cycleMinutes, 60, 120, base.cycleMinutes),
    fallAsleepMinutes: clamp(p.fallAsleepMinutes, 0, 90, base.fallAsleepMinutes),
    awakeMinutes: clamp(p.awakeMinutes, 0, 120, base.awakeMinutes),
    sleepNeedMinutes: clamp(p.sleepNeedMinutes, 240, 720, base.sleepNeedMinutes),
  };
}

export function isSameProfile(a: SleepProfile, b: SleepProfile): boolean {
  return (
    a.cycleMinutes === b.cycleMinutes &&
    a.fallAsleepMinutes === b.fallAsleepMinutes &&
    a.awakeMinutes === b.awakeMinutes &&
    a.sleepNeedMinutes === b.sleepNeedMinutes
  );
}
