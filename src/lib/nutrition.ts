/**
 * Daily nutrition and hydration check-ins (pure, shared by the client preview
 * and api/sendReminders).
 *
 * Four messages a day, anchored to the user's wake and bed times:
 *  - wake:      today's targets, first water
 *  - midday:    wake + 5h
 *  - afternoon: wake + 10h
 *  - evening:   1h before bed
 *
 * Water is split 20/30/30/20 across the four; calories and protein are paced
 * evenly across the waking day. Nothing here needs logged intake: each
 * check-in says where the user should be by now.
 */

import { localTimeIn, timeToMinutes, type ReminderMessage } from './reminders.js';

/** A nutrition "day" runs 4am to 4am so a 12:30am bedtime belongs to the day before. */
export const DAY_START_MINUTES = 4 * 60;
/** How long after its time a check-in may still be sent. */
export const CHECKIN_WINDOW_MINUTES = 90;

export type CheckinId = 'wake' | 'midday' | 'afternoon' | 'evening';

export interface NutritionPlan {
  calories: number;
  protein: number;
  carbs: number | null;
  fat: number | null;
  waterOz: number;
  /** "HH:MM" (24h). */
  wakeTime: string;
  /** "HH:MM" (24h); at or before the wake time means after midnight. */
  bedTime: string;
}

export interface Checkin {
  id: CheckinId;
  /** Minutes since midnight of the nutrition day; past 1440 means after midnight. */
  minutes: number;
  /** Water to drink at this check-in. */
  waterOz: number;
  /** Water the user should already have had before this check-in. */
  waterBefore: number;
  /** Share of the waking day that has passed, 0 to 1. */
  fraction: number;
}

export interface NutritionLocalTime {
  /** "YYYY-MM-DD" of the nutrition day (the day before, between midnight and 4am). */
  dayKey: string;
  /** Minutes since that day's midnight, 240 to 1679. */
  minutes: number;
}

/** Defaults taken from the Squared Away plan (off-day schedule). */
export const DEFAULT_PLAN: NutritionPlan = {
  calories: 3000,
  protein: 180,
  carbs: null,
  fat: null,
  waterOz: 100,
  wakeTime: '08:30',
  bedTime: '00:30',
};

const WATER_SHARES = [0.2, 0.3, 0.3, 0.2];
const IDS: CheckinId[] = ['wake', 'midday', 'afternoon', 'evening'];

function roundTo(value: number, step: number): number {
  return Math.round(value / step) * step;
}

/** Wake and bed as minutes on the nutrition-day clock, bed always after wake. */
export function wakingWindow(plan: NutritionPlan): { wake: number; bed: number } {
  let wake = timeToMinutes(plan.wakeTime);
  if (wake < DAY_START_MINUTES) wake += 1440;
  let bed = timeToMinutes(plan.bedTime);
  while (bed <= wake) bed += 1440;
  return { wake, bed };
}

/** Splits the water goal 20/30/30/20 in 5 oz steps; rounding slack goes to the afternoon. */
export function waterSplit(goalOz: number): number[] {
  const goal = Math.max(0, Math.round(goalOz));
  const parts = WATER_SHARES.map((share) => roundTo(goal * share, 5));
  parts[2] += goal - parts.reduce((sum, oz) => sum + oz, 0);
  return parts;
}

export function buildCheckins(plan: NutritionPlan): Checkin[] {
  const { wake, bed } = wakingWindow(plan);
  const length = bed - wake;
  const evening = bed - 60;
  // On a short day the fixed offsets would pass the evening check-in, so cap them.
  const times = [wake, Math.min(wake + 300, wake + length * 0.35), Math.min(wake + 600, wake + length * 0.65), evening];
  const water = waterSplit(plan.waterOz);
  let before = 0;
  return IDS.map((id, i) => {
    const minutes = Math.round(times[i]);
    const checkin: Checkin = {
      id,
      minutes,
      waterOz: water[i],
      waterBefore: before,
      fraction: Math.min(1, Math.max(0, (minutes - wake) / length)),
    };
    before += water[i];
    return checkin;
  });
}

/** Current time on the nutrition-day clock for an IANA timezone. */
export function nutritionLocalTime(now: Date, timeZone: string): NutritionLocalTime {
  const shifted = localTimeIn(new Date(now.getTime() - DAY_START_MINUTES * 60_000), timeZone);
  return { dayKey: shifted.dateKey, minutes: shifted.minutes + DAY_START_MINUTES };
}

/**
 * Check-ins whose window is open and that have not gone out today. Usually
 * zero or one; if several are open at once only the latest is worth sending.
 */
export function dueCheckins(
  plan: NutritionPlan,
  local: NutritionLocalTime,
  sentDay: string | null,
  sentIds: string[],
): Checkin[] {
  const sent = sentDay === local.dayKey ? new Set(sentIds) : new Set<string>();
  return buildCheckins(plan).filter(
    (c) => !sent.has(c.id) && local.minutes >= c.minutes && local.minutes < c.minutes + CHECKIN_WINDOW_MINUTES,
  );
}

function num(value: number): string {
  return Math.round(value).toLocaleString('en-US');
}

function targetList(plan: NutritionPlan): string {
  const parts = [`${num(plan.waterOz)} oz water`, `${num(plan.calories)} cal`, `${num(plan.protein)}g protein`];
  if (plan.carbs) parts.push(`${num(plan.carbs)}g carbs`);
  if (plan.fat) parts.push(`${num(plan.fat)}g fat`);
  return parts.join(', ');
}

export interface WorkoutContext {
  /** The split day that is up, if the user has not trained today. */
  upNextDay: string | null;
  trainedToday: boolean;
}

const TITLES: Record<CheckinId, string> = {
  wake: "Today's targets",
  midday: 'Midday check',
  afternoon: 'Afternoon check',
  evening: 'Last check',
};

/**
 * The message for one check-in. The morning and evening ones also carry the
 * workout reminder, so it still arrives when push notifications are not working.
 */
export function checkinMessage(checkin: Checkin, plan: NutritionPlan, workout?: WorkoutContext): ReminderMessage {
  const paceCal = num(roundTo(plan.calories * checkin.fraction, 50));
  const paceProtein = num(roundTo(plan.protein * checkin.fraction, 5));
  const after = checkin.waterBefore + checkin.waterOz;
  let body: string;
  if (checkin.id === 'wake') {
    body = `${targetList(plan)}. Start with ${checkin.waterOz} oz in the next hour.`;
    if (workout && !workout.trainedToday && workout.upNextDay) body += ` Up today: ${workout.upNextDay}.`;
  } else if (checkin.id === 'evening') {
    body = `You should be near ${checkin.waterBefore} oz water, ${paceCal} cal and ${paceProtein}g protein. Finish with ${checkin.waterOz} oz to hit ${after} oz.`;
    if (workout && !workout.trainedToday && workout.upNextDay) body += ` No workout logged yet: ${workout.upNextDay} is still waiting.`;
  } else {
    body = `You should be at ${checkin.waterBefore} oz water, about ${paceCal} cal and ${paceProtein}g protein. Drink ${checkin.waterOz} oz now to reach ${after} oz.`;
  }
  return { title: TITLES[checkin.id], body, tag: `nutrition-${checkin.id}`, url: '/' };
}

export const SMS_OPT_OUT_LINE = 'Reply STOP to opt out, HELP for help.';

/** Sent once, right after opting in. Must match the text registered with the carrier. */
export const SMS_OPT_IN_CONFIRMATION =
  "Van Training: You're signed up for daily water, calorie and macro reminders, up to 4 msgs/day. Msg & data rates may apply. Reply HELP for help, STOP to cancel.";

/** Text-message form of a notification; `withOptOut` adds the STOP/HELP line. */
export function smsText(message: ReminderMessage, withOptOut = false): string {
  const text = `Van Training: ${message.title}. ${message.body}`;
  return withOptOut ? `${text} ${SMS_OPT_OUT_LINE}` : text;
}

/** Minutes on the nutrition-day clock → "8:30 AM". */
export function formatClock(minutes: number): string {
  const m = ((Math.round(minutes) % 1440) + 1440) % 1440;
  const hour24 = Math.floor(m / 60);
  const hour = hour24 % 12 === 0 ? 12 : hour24 % 12;
  return `${hour}:${String(m % 60).padStart(2, '0')} ${hour24 < 12 ? 'AM' : 'PM'}`;
}
