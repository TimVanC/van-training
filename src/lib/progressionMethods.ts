/**
 * The ways a split can progress. Chosen per split when it is created or
 * edited; stored in `splits.progression_method`. Pure module shared by the
 * client, the API functions and the coach's knowledge.
 */

export const PROGRESSION_METHODS = ['van', 'double', 'linear', 'log'] as const;

export type ProgressionMethod = (typeof PROGRESSION_METHODS)[number];

export const DEFAULT_PROGRESSION_METHOD: ProgressionMethod = 'van';

export interface ProgressionMethodInfo {
  id: ProgressionMethod;
  name: string;
  /** One line for the picker. */
  summary: string;
  /** A short paragraph for the expanded description. */
  detail: string;
}

export const PROGRESSION_METHOD_INFO: Record<ProgressionMethod, ProgressionMethodInfo> = {
  van: {
    id: 'van',
    name: 'Van method',
    summary: 'Heaviest set first, climb one set at a time.',
    detail:
      'Open every exercise with your top weight while you are fresh, then drop weight on later sets if you need to stay near failure. When the top set is ready, only that set moves up (4×90 becomes 1×100 + 3×90), and the rest follow one at a time until every set is at the new weight. If the weight stalls you add reps set by set instead, and after three sessions going backwards the app pulls the weight back about 10% so you can rebuild. The app works out each set\'s target for you.',
  },
  double: {
    id: 'double',
    name: 'Double progression',
    summary: 'Same weight on every set; add weight once every set hits the top of the range.',
    detail:
      'All sets use the same weight. Each session you try to add a rep somewhere. Once every set reaches the top of the rep range, the weight goes up and you start again at the bottom of the range. Simple and forgiving; the classic way to progress on machines and isolation work.',
  },
  linear: {
    id: 'linear',
    name: 'Linear',
    summary: 'Add weight every session you hit your reps.',
    detail:
      'Same weight on every set. Hit the bottom of the rep range on every set and the weight goes up next time. Miss it and you repeat the weight. Three misses in a row and the weight drops about 10% to reset. Fast progress for newer lifters and for the big barbell lifts; it stalls sooner than the other methods.',
  },
  log: {
    id: 'log',
    name: 'Just log',
    summary: 'No targets. You pick the weights; the app keeps the history.',
    detail:
      'The app shows what you did last time for reference and tracks everything (history, muscles, peak strength), but suggests nothing. Good for a program that already tells you what to lift, or when you want to run your own progression by feel.',
  },
};

export function isProgressionMethod(value: unknown): value is ProgressionMethod {
  return typeof value === 'string' && (PROGRESSION_METHODS as readonly string[]).includes(value);
}

/** Accepts any input and returns a valid method, falling back to the default. */
export function toProgressionMethod(value: unknown): ProgressionMethod {
  return isProgressionMethod(value) ? value : DEFAULT_PROGRESSION_METHOD;
}
