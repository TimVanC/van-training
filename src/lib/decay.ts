/**
 * Muscle decay: how much strength a muscle has probably lost since it was
 * last trained. No workout logged means no workout happened.
 *
 * Two inputs. The typical-lifter curve (`standardLoss`) says what a typical
 * lifter loses after a layoff: nothing for about four weeks, then a loss that
 * grows and flattens. The lifter's own log says what *they* lost on past
 * comebacks: every gap of four weeks or more between two sessions of the same
 * lift is an observation (strength just before versus the first session back).
 * Those observations scale the curve per muscle and outweigh it almost at
 * once: one comeback is a coin flip with the curve, three make it three to
 * one. With none, the curve stands alone.
 *
 * Pure module shared by the API function and the client.
 */

import { MUSCLE_GROUPS, exerciseProfile, type MuscleGroup } from './muscles.js';
import { BODYWEIGHT_LBS, type LiftSeries, type PeakSetRow } from './peak.js';

/** Round an estimated load to what a gym can actually set. */
function roundLoad(weight: number): number {
  const step = Math.abs(weight) >= 100 ? 5 : 2.5;
  return Math.round(weight / step) * step;
}

const DAY_MS = 86_400_000;

/** Nothing is lost inside this many days; it is also the shortest gap that counts as a comeback. */
export const DECAY_GRACE_DAYS = 28;

/** Gaps longer than this are a different life, not a comeback worth learning from. */
const MAX_COMEBACK_GAP_DAYS = 400;

/**
 * How many comeback-equivalent observations the typical curve is worth when
 * blending. One: the lifter's own history is the main input as soon as there
 * is any, and the curve is only a tiebreaker.
 */
const PRIOR_WEIGHT = 1;

/** A set credits a muscle when the exercise loads it at least this much. */
const TRAINS_MUSCLE = 0.5;

/**
 * Expected strength loss for a typical lifter by days away, as [days, loss]
 * points joined by straight lines. A middle ground between the general
 * detraining literature (mostly untrained or team-sport subjects) and the
 * thinner data on trained lifters (checked 2026-12-05):
 * - General: losses become statistically significant after the third week
 *   (Bosquet 2013 meta-analysis of 103 studies); 3-week breaks cost about
 *   2-3% (Ogasawara 2013); 7-8 weeks off cost athletes about 14-15%; pooled
 *   losses run 5-15% (Encarnação 2022).
 * - Trained lifters: no significant 1RM loss at 2 weeks (Hortobágyi 1993,
 *   power athletes; Hwang 2017) and none over 6 weeks in recreationally
 *   trained men (Kraemer 2002), with power and eccentric force going first;
 *   Mujika & Padilla put strength as "readily maintained" for up to 4 weeks.
 *   Gains from heavy training are the kind that stick (Encarnação 2022), and
 *   myonuclei are kept through a layoff (Cumming 2024).
 * - Hence a 4-week grace and about 6% at six weeks, between the general 8% and
 *   the trained lifter's roughly nothing. Past 14 weeks the evidence thins:
 *   strength is kept better than size and gains stay above the untrained
 *   baseline after long layoffs (Häkkinen 2000), so the tail slides gently and
 *   flattens near 25%. The lifter's own comebacks override all of this where
 *   they exist.
 */
const STANDARD_CURVE: ReadonlyArray<readonly [number, number]> = [
  [DECAY_GRACE_DAYS, 0],
  [42, 0.06],
  [63, 0.09],
  [98, 0.13],
  [180, 0.18],
  [365, 0.22],
  [730, 0.25],
];

/** Share of strength a typical lifter loses after `days` without training a muscle (0..0.25). */
export function standardLoss(days: number): number {
  if (!(days > DECAY_GRACE_DAYS)) return 0;
  for (let i = 1; i < STANDARD_CURVE.length; i += 1) {
    const [d0, l0] = STANDARD_CURVE[i - 1];
    const [d1, l1] = STANDARD_CURVE[i];
    if (days <= d1) return l0 + ((days - d0) / (d1 - d0)) * (l1 - l0);
  }
  return STANDARD_CURVE[STANDARD_CURVE.length - 1][1];
}

export interface ComebackEvent {
  liftKey: string;
  liftLabel: string;
  group: MuscleGroup;
  /** Last session before the gap. */
  before: string;
  /** First session after it. */
  after: string;
  gapDays: number;
  /** Strength lost over the gap, as a share of the pre-gap strength (negative = came back stronger). */
  observedLoss: number;
  /** What the typical-lifter curve expected for that gap. */
  standardLoss: number;
}

export interface DecayExercise {
  key: string;
  label: string;
  lastTrained: string;
  daysSince: number;
  /** Best set last time. */
  lastWeight: number;
  lastReps: number;
  lastE1rm: number;
  bodyweight: boolean;
  /** Estimated loss share for this lift today. */
  lossPct: number;
  /** lastE1rm after the estimated loss. */
  estimatedE1rm: number;
  /** For a loaded lift: what the last set's weight probably comes to now, at the same reps. */
  estimatedWeight: number;
  /** For a bodyweight lift: the reps that last set probably comes to now. */
  estimatedReps: number;
}

export interface DecayMuscle {
  group: MuscleGroup;
  lastTrained: string;
  daysSince: number;
  /** Textbook loss for this gap, in percent. */
  standardPct: number;
  /** Final estimate after the lifter's own comebacks are weighed in, in percent. */
  lossPct: number;
  /** Comebacks in the log that informed this muscle's estimate. */
  events: number;
  /** Whether those comebacks were this muscle's own or the whole log's. */
  eventsScope: 'muscle' | 'all';
  /** Multiplier the lifter's history applies to the typical-lifter curve (1 = typical). */
  factor: number;
  /** Up to four of the muscle's lifts, most recently trained first. */
  exercises: DecayExercise[];
}

export interface DecayReport {
  /** Muscles past the grace period, longest layoff first. */
  decaying: DecayMuscle[];
  /** Muscles trained inside the grace period. */
  fresh: Array<{ group: MuscleGroup; lastTrained: string; daysSince: number }>;
  /** Muscles with no training on record. */
  untracked: MuscleGroup[];
  calibration: {
    events: number;
    /** Overall multiplier across every comeback in the log (1 = typical lifter). */
    factor: number;
    /** The comebacks themselves, most recent first, for the "how we know" view. */
    sample: ComebackEvent[];
  };
}

function daysBetween(fromIso: string, to: Date): number {
  const from = Date.parse(fromIso.length === 10 ? `${fromIso}T12:00:00` : fromIso);
  return Math.max(0, Math.floor((to.getTime() - from) / DAY_MS));
}

function dateOnly(iso: string): string {
  return iso.slice(0, 10);
}

/** Every comeback in the log: a gap of four weeks or more between sessions of one lift. */
export function findComebacks(series: LiftSeries[]): ComebackEvent[] {
  const events: ComebackEvent[] = [];
  for (const lift of series) {
    const p = lift.points;
    for (let i = 1; i < p.length; i += 1) {
      if (p[i].dateEstimated || p[i - 1].dateEstimated) continue;
      const gap = daysBetween(p[i - 1].date, new Date(`${p[i].date}T12:00:00`));
      if (gap < DECAY_GRACE_DAYS || gap > MAX_COMEBACK_GAP_DAYS) continue;
      // Strength going in: the best of the last three sessions before the gap, so one
      // bad day before a holiday doesn't read as a smaller loss.
      let before = 0;
      for (let j = Math.max(0, i - 3); j < i; j += 1) before = Math.max(before, p[j].e1rm);
      if (before <= 0) continue;
      const observed = Math.max(-0.3, Math.min(0.8, 1 - p[i].e1rm / before));
      events.push({
        liftKey: lift.key,
        liftLabel: lift.label,
        group: lift.group,
        before: p[i - 1].date,
        after: p[i].date,
        gapDays: gap,
        observedLoss: observed,
        standardLoss: standardLoss(gap),
      });
    }
  }
  return events.sort((a, b) => b.after.localeCompare(a.after));
}

/**
 * Multiplier on the typical-lifter curve from a set of comebacks: the ratio of
 * what was lost to what the curve expected, pulled toward 1 by a prior worth
 * PRIOR_WEIGHT observations. One comeback already counts as much as the
 * curve; a handful all but replace it.
 */
export function personalFactor(events: ComebackEvent[]): { factor: number; events: number } {
  let observed = 0;
  let expected = 0;
  let n = 0;
  for (const e of events) {
    if (e.standardLoss < 0.01) continue;
    observed += e.observedLoss;
    expected += e.standardLoss;
    n += 1;
  }
  if (n === 0 || expected <= 0) return { factor: 1, events: 0 };
  const raw = Math.max(0, Math.min(3, observed / expected));
  return { factor: (n * raw + PRIOR_WEIGHT) / (n + PRIOR_WEIGHT), events: n };
}

function lastTrainedByMuscle(rows: PeakSetRow[]): Map<MuscleGroup, string> {
  const last = new Map<MuscleGroup, string>();
  const cache = new Map<string, Partial<Record<MuscleGroup, number>> | null>();
  for (const row of rows) {
    if (row.excluded) continue;
    let load = cache.get(row.exerciseName);
    if (load === undefined) {
      load = exerciseProfile(row.exerciseName)?.load ?? null;
      cache.set(row.exerciseName, load);
    }
    if (!load) continue;
    const date = dateOnly(row.date);
    for (const group of MUSCLE_GROUPS) {
      if ((load[group] ?? 0) < TRAINS_MUSCLE) continue;
      const prev = last.get(group);
      if (!prev || date > prev) last.set(group, date);
    }
  }
  return last;
}

export function computeDecayReport(rows: PeakSetRow[], series: LiftSeries[], now: Date): DecayReport {
  const comebacks = findComebacks(series);
  const overall = personalFactor(comebacks);
  const lastByMuscle = lastTrainedByMuscle(rows);

  const decaying: DecayMuscle[] = [];
  const fresh: DecayReport['fresh'] = [];
  const untracked: MuscleGroup[] = [];

  for (const group of MUSCLE_GROUPS) {
    const lastTrained = lastByMuscle.get(group);
    if (!lastTrained) {
      untracked.push(group);
      continue;
    }
    const daysSince = daysBetween(lastTrained, now);
    if (daysSince <= DECAY_GRACE_DAYS) {
      fresh.push({ group, lastTrained, daysSince });
      continue;
    }

    // This muscle's own comebacks first; with fewer than two, lean on the whole log.
    const own = personalFactor(comebacks.filter((e) => e.group === group));
    const useOwn = own.events >= 2;
    const { factor, events } = useOwn ? own : overall;
    const standard = standardLoss(daysSince);
    const loss = Math.min(0.6, standard * factor);

    const exercises: DecayExercise[] = series
      .filter((lift) => lift.group === group && lift.points.length > 0)
      .map((lift) => {
        const last = lift.points[lift.points.length - 1];
        const days = daysBetween(last.date, now);
        const liftLoss = Math.min(0.6, standardLoss(days) * factor);
        const keep = 1 - liftLoss;
        // Bodyweight lifts: the loss lands on total load (body + added), so
        // express it as reps at the same added weight instead of a weight.
        const total = BODYWEIGHT_LBS + last.weight;
        const repsNow = lift.bodyweight ? Math.max(1, Math.round(((keep * total * (1 + Math.min(last.reps, 20) / 30)) / total - 1) * 30)) : last.reps;
        return {
          key: lift.key,
          label: lift.label,
          lastTrained: last.date,
          daysSince: days,
          lastWeight: last.weight,
          lastReps: last.reps,
          lastE1rm: Math.round(last.e1rm),
          bodyweight: lift.bodyweight,
          lossPct: Math.round(liftLoss * 100),
          estimatedE1rm: Math.round(last.e1rm * keep),
          estimatedWeight: roundLoad(last.weight * keep),
          estimatedReps: Math.min(last.reps, repsNow),
        };
      })
      .sort((a, b) => b.lastTrained.localeCompare(a.lastTrained) || b.lastE1rm - a.lastE1rm)
      .slice(0, 4);

    decaying.push({
      group,
      lastTrained,
      daysSince,
      standardPct: Math.round(standard * 100),
      lossPct: Math.round(loss * 100),
      events,
      eventsScope: useOwn ? 'muscle' : 'all',
      factor: Number(factor.toFixed(2)),
      exercises,
    });
  }

  decaying.sort((a, b) => b.daysSince - a.daysSince);
  fresh.sort((a, b) => b.daysSince - a.daysSince);

  return {
    decaying,
    fresh,
    untracked,
    calibration: { events: overall.events, factor: Number(overall.factor.toFixed(2)), sample: comebacks.slice(0, 12) },
  };
}

/** "3 weeks", "2 months": how long a muscle has been left alone, in round words. */
export function describeGap(days: number): string {
  if (days < 14) return `${days} days`;
  const weeks = Math.round(days / 7);
  if (weeks < 9) return `${weeks} weeks`;
  const months = Math.round(days / 30.4);
  return months < 2 ? '2 months' : `${months} months`;
}
