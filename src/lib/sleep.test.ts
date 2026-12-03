import { describe, expect, it } from 'vitest';
import {
  GARMIN_PROFILE,
  STANDARD_PROFILE,
  bedtimesForWake,
  fitFor,
  formatDuration,
  nextOccurrence,
  sanitizeProfile,
  timeInBedMinutes,
  wakeTimesForBed,
} from './sleep';

const at = (h: number, m: number) => new Date(2026, 11, 3, h, m, 0, 0);
const hhmm = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

describe('timeInBedMinutes', () => {
  it('adds fall-asleep, cycles and awake buffer', () => {
    expect(timeInBedMinutes(5, GARMIN_PROFILE)).toBe(14 + 450 + 18);
    expect(timeInBedMinutes(5, STANDARD_PROFILE)).toBe(14 + 450);
  });
});

describe('wakeTimesForBed', () => {
  it('matches the hand-computed alarms for a 2:45 AM bedtime', () => {
    const rows = wakeTimesForBed(at(2, 45), GARMIN_PROFILE);
    const byCycles = Object.fromEntries(rows.map((r) => [r.cycles, r]));
    expect(hhmm(byCycles[4].time)).toBe('09:17');
    expect(hhmm(byCycles[5].time)).toBe('10:47');
    expect(hhmm(byCycles[6].time)).toBe('12:17');
    // Sleepytime column is 18 minutes earlier (no awake buffer).
    expect(hhmm(byCycles[5].standardTime)).toBe('10:29');
  });

  it('sorts earliest alarm first and recommends the first option meeting the need', () => {
    const rows = wakeTimesForBed(at(2, 45), GARMIN_PROFILE);
    expect(rows.map((r) => r.cycles)).toEqual([3, 4, 5, 6]);
    // Need is 500 min: 6 cycles (540) is the only one that meets it.
    expect(rows.find((r) => r.recommended)?.cycles).toBe(6);
    expect(rows.map((r) => r.fit)).toEqual(['short', 'short', 'close', 'meets']);
  });

  it('recommends the longest option when none meets the need', () => {
    const p = { ...GARMIN_PROFILE, sleepNeedMinutes: 700 };
    const rows = wakeTimesForBed(at(2, 45), p);
    expect(rows.find((r) => r.recommended)?.cycles).toBe(6);
  });
});

describe('bedtimesForWake', () => {
  it('is the inverse of wakeTimesForBed', () => {
    const wake = at(10, 45);
    const rows = bedtimesForWake(wake, GARMIN_PROFILE);
    for (const r of rows) {
      const back = wakeTimesForBed(r.time, GARMIN_PROFILE).find((w) => w.cycles === r.cycles)!;
      expect(back.time.getTime()).toBe(wake.getTime());
    }
    expect(rows.map((r) => r.cycles)).toEqual([6, 5, 4, 3]); // earliest bedtime first
  });
});

describe('fitFor', () => {
  it('bands around the sleep need', () => {
    expect(fitFor(540, GARMIN_PROFILE)).toBe('meets');
    expect(fitFor(450, GARMIN_PROFILE)).toBe('close');
    expect(fitFor(360, GARMIN_PROFILE)).toBe('short');
  });
});

describe('nextOccurrence', () => {
  it('uses today when the time is still ahead', () => {
    const now = at(2, 20);
    expect(nextOccurrence('10:45', now).getDate()).toBe(3);
  });
  it('rolls to tomorrow when the time has passed', () => {
    const now = at(14, 0);
    expect(nextOccurrence('10:45', now).getDate()).toBe(4);
  });
});

describe('sanitizeProfile', () => {
  it('clamps nonsense and fills NaN with defaults', () => {
    const p = sanitizeProfile({ cycleMinutes: 0, fallAsleepMinutes: NaN, awakeMinutes: 999, sleepNeedMinutes: 500 }, GARMIN_PROFILE);
    expect(p).toEqual({ cycleMinutes: 60, fallAsleepMinutes: 14, awakeMinutes: 120, sleepNeedMinutes: 500 });
  });
});

describe('standard profile', () => {
  it('reproduces Sleepytime exactly for a 7:00 AM alarm', () => {
    const rows = bedtimesForWake(at(7, 0), STANDARD_PROFILE);
    // Sleepytime: 9:46 PM, 11:16 PM, 12:46 AM, 2:16 AM for 6..3 cycles.
    expect(rows.map((r) => hhmm(r.time))).toEqual(['21:46', '23:16', '00:46', '02:16']);
    expect(rows.every((r) => r.time.getTime() === r.standardTime.getTime())).toBe(true);
    expect(rows.map((r) => r.fit)).toEqual(['meets', 'close', 'short', 'short']);
  });
});

describe('formatDuration', () => {
  it('formats hours and minutes', () => {
    expect(formatDuration(540)).toBe('9h');
    expect(formatDuration(500)).toBe('8h 20m');
    expect(formatDuration(45)).toBe('45m');
  });
});
