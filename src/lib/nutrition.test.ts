import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PLAN,
  buildCheckins,
  checkinMessage,
  dueCheckins,
  formatClock,
  nutritionLocalTime,
  smsText,
  waterSplit,
  type NutritionPlan,
} from './nutrition';

const plan: NutritionPlan = { ...DEFAULT_PLAN };

describe('waterSplit', () => {
  it('splits 100 oz as 20/30/30/20', () => {
    expect(waterSplit(100)).toEqual([20, 30, 30, 20]);
  });

  it('always adds up to the goal', () => {
    for (const goal of [64, 90, 100, 120, 128, 133]) {
      expect(waterSplit(goal).reduce((a, b) => a + b, 0)).toBe(goal);
    }
  });
});

describe('buildCheckins', () => {
  it('anchors to wake and bed, with bed after midnight', () => {
    const checkins = buildCheckins(plan);
    expect(checkins.map((c) => formatClock(c.minutes))).toEqual(['8:30 AM', '1:30 PM', '6:30 PM', '11:30 PM']);
    expect(checkins.map((c) => c.waterBefore)).toEqual([0, 20, 50, 80]);
    expect(checkins[0].fraction).toBe(0);
    expect(checkins[3].fraction).toBeCloseTo(15 / 16);
  });

  it('keeps check-ins in order on a short day', () => {
    const minutes = buildCheckins({ ...plan, wakeTime: '12:00', bedTime: '20:00' }).map((c) => c.minutes);
    expect([...minutes].sort((a, b) => a - b)).toEqual(minutes);
    expect(new Set(minutes).size).toBe(4);
  });

  it('handles a late riser whose day ends after 2am', () => {
    const checkins = buildCheckins({ ...plan, wakeTime: '10:00', bedTime: '02:00' });
    expect(formatClock(checkins[3].minutes)).toBe('1:00 AM');
    expect(checkins[3].minutes).toBe(25 * 60);
  });
});

describe('nutritionLocalTime', () => {
  it('counts the small hours as the day before', () => {
    // 00:45 Eastern on Dec 16 is still the Dec 15 nutrition day.
    const local = nutritionLocalTime(new Date('2026-12-16T05:45:00Z'), 'America/New_York');
    expect(local).toEqual({ dayKey: '2026-12-15', minutes: 24 * 60 + 45 });
  });

  it('starts a new day at 4am', () => {
    const local = nutritionLocalTime(new Date('2026-12-16T09:00:00Z'), 'America/New_York');
    expect(local).toEqual({ dayKey: '2026-12-16', minutes: 4 * 60 });
  });
});

describe('dueCheckins', () => {
  const at = (minutes: number) => ({ dayKey: '2026-12-15', minutes });

  it('is due inside the window only', () => {
    expect(dueCheckins(plan, at(8 * 60 + 29), null, [])).toEqual([]);
    expect(dueCheckins(plan, at(8 * 60 + 30), null, []).map((c) => c.id)).toEqual(['wake']);
    expect(dueCheckins(plan, at(9 * 60 + 59), null, []).map((c) => c.id)).toEqual(['wake']);
    expect(dueCheckins(plan, at(10 * 60), null, [])).toEqual([]);
  });

  it('does not repeat a check-in already sent today', () => {
    expect(dueCheckins(plan, at(8 * 60 + 40), '2026-12-15', ['wake'])).toEqual([]);
  });

  it("ignores yesterday's sent list", () => {
    expect(dueCheckins(plan, at(8 * 60 + 40), '2026-12-14', ['wake']).map((c) => c.id)).toEqual(['wake']);
  });

  it('sends the evening check-in before a past-midnight bedtime', () => {
    expect(dueCheckins(plan, at(23 * 60 + 35), '2026-12-15', ['wake', 'midday', 'afternoon']).map((c) => c.id)).toEqual([
      'evening',
    ]);
  });
});

describe('checkinMessage', () => {
  const [wake, midday, , evening] = buildCheckins(plan);

  it('opens the day with the full targets', () => {
    const message = checkinMessage(wake, plan, { upNextDay: 'Push A', trainedToday: false });
    expect(message.body).toBe('100 oz water, 3,000 cal, 180g protein. Start with 20 oz in the next hour. Up today: Push A.');
  });

  it('lists carbs and fat when set', () => {
    expect(checkinMessage(wake, { ...plan, carbs: 350, fat: 90 }).body).toContain('180g protein, 350g carbs, 90g fat.');
  });

  it('paces calories and protein through the day', () => {
    expect(checkinMessage(midday, plan).body).toBe(
      'You should be at 20 oz water, about 950 cal and 55g protein. Drink 30 oz now to reach 50 oz.',
    );
  });

  it('nudges about an unlogged workout in the evening, but not once trained', () => {
    expect(checkinMessage(evening, plan, { upNextDay: 'Push A', trainedToday: false }).body).toContain('Push A is still waiting');
    expect(checkinMessage(evening, plan, { upNextDay: 'Push A', trainedToday: true }).body).not.toContain('Push A');
  });

  it('fits the morning text in one SMS segment', () => {
    const text = smsText(checkinMessage(wake, plan), true);
    expect(text.startsWith("Van Training: Today's targets. 100 oz water")).toBe(true);
    expect(text.endsWith('Reply STOP to opt out, HELP for help.')).toBe(true);
    expect(text.length).toBeLessThanOrEqual(160);
  });
});
