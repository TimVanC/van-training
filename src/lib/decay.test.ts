import { describe, expect, it } from 'vitest';
import { computeDecayReport, findComebacks, personalFactor, standardLoss } from './decay';
import { buildLiftSeries, type PeakSetRow } from './peak';

let seq = 0;
const row = (date: string, exerciseName: string, weight: number, reps: number): PeakSetRow => ({
  sessionKey: `${date}-${exerciseName}-${(seq += 1)}`,
  date,
  dateEstimated: false,
  splitName: 'PPL',
  splitAbbr: 'PPL',
  exerciseName,
  weight,
  reps,
  source: 'app',
});

describe('standardLoss', () => {
  it('is zero inside the grace period and grows after it', () => {
    expect(standardLoss(10)).toBe(0);
    expect(standardLoss(28)).toBe(0);
    expect(standardLoss(42)).toBeCloseTo(0.06);
    expect(standardLoss(98)).toBeCloseTo(0.13);
    expect(standardLoss(365)).toBeCloseTo(0.22);
    expect(standardLoss(2000)).toBeCloseTo(0.25);
  });
});

describe('findComebacks + personalFactor', () => {
  it('reads a layoff as strength before versus the first session back', () => {
    const rows = [
      row('2026-01-01', 'Leg Press', 400, 8),
      row('2026-01-08', 'Leg Press', 410, 8),
      row('2026-03-01', 'Leg Press', 360, 8), // 52 days off
      row('2026-03-08', 'Leg Press', 380, 8),
    ];
    const events = findComebacks(buildLiftSeries(rows));
    expect(events).toHaveLength(1);
    expect(events[0].gapDays).toBe(52);
    expect(events[0].observedLoss).toBeCloseTo(1 - 360 / 410, 3);
    expect(events[0].standardLoss).toBeGreaterThan(0.06);
  });

  it('lets the lifter\'s own comebacks outweigh the typical curve', () => {
    const event = { liftKey: 'x', liftLabel: 'x', group: 'Quads' as const, before: '', after: '', gapDays: 60, observedLoss: 0.3, standardLoss: 0.1 };
    // raw 3x, blended with a prior worth one event at 1x → (3 + 1) / 2
    expect(personalFactor([event]).factor).toBeCloseTo(2);
    // three events: (9 + 1) / 4
    expect(personalFactor([event, event, event]).factor).toBeCloseTo(2.5);
    expect(personalFactor([]).factor).toBe(1);
  });
});

describe('computeDecayReport', () => {
  it('lists muscles past the grace period with a typical or calibrated loss', () => {
    const rows = [
      row('2026-09-28', 'Leg Press', 400, 8),
      row('2026-10-12', 'Leg Press', 420, 8),
      row('2026-10-12', 'Hamstring Curl', 120, 10),
      row('2026-11-30', 'Lat Pulldown', 180, 10),
    ];
    const report = computeDecayReport(rows, buildLiftSeries(rows), new Date('2026-12-04T12:00:00'));
    const quads = report.decaying.find((m) => m.group === 'Quads')!;
    expect(quads.lastTrained).toBe('2026-10-12');
    expect(quads.daysSince).toBe(53);
    expect(quads.events).toBe(0);
    expect(quads.lossPct).toBe(quads.standardPct);
    expect(quads.exercises[0].label).toBe('Leg Press');
    expect(quads.exercises[0].estimatedE1rm).toBeLessThan(quads.exercises[0].lastE1rm);
    expect(quads.exercises[0].estimatedWeight).toBeLessThan(420);
    expect(quads.eventsScope).toBe('all');
    expect(report.fresh.map((f) => f.group)).toContain('Back');
    expect(report.decaying[0].daysSince).toBeGreaterThanOrEqual(report.decaying[1].daysSince);
  });
});
