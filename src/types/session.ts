export interface PlateBreakdown {
  plate45: number;
  plate35: number;
  plate25: number;
  plate10: number;
  plate5: number;
  /** Count of 2.5 lb plates (per side). Defaults to 0 for sets logged before this denomination was tracked. */
  plate2_5: number;
  sled: number;
}

export interface RecentLift {
  weight: string | number;
  reps: string | number;
  rir: string | number;
  plateBreakdown?: PlateBreakdown;
}

export interface RecommendedPlanSet {
  setNumber: number;
  weight: number;
  targetReps: number;
  targetRIR: number;
}

export interface ProgressionMetrics {
  lastTopSetWeight?: number;
  lastTopSetReps?: number;
  estimatedOneRepMax?: number;
  totalReps?: number;
}

export interface HistorySession {
  /** ISO date string in `YYYY-MM-DD` form (server-local). */
  date: string;
  sets: RecentLift[];
  /** The note written for this exercise in that session, if any. */
  note?: string;
}

export type ProgressionPhase = 'baseline' | 'ladder' | 'build' | 'hold' | 'rep-ladder' | 'deload';

/** What scaled expected strength for a plan: today's earlier lifts, or time away. */
export type PlanAdjustment = 'fatigue' | 'layoff';

export interface RecentLiftsResponse {
  lastTrained?: string;
  sets: RecentLift[];
  /** Day-level note from the last session that included this exercise. */
  previousNote?: string;
  /** Note written for this exercise itself in that session. */
  previousExerciseNote?: string;
  recommendedPlan?: RecommendedPlanSet[] | null;
  /** Which progression strategy produced the plan. */
  planPhase?: ProgressionPhase;
  /** Human-readable explanation of why this plan was recommended. */
  planRationale?: string;
  planAdjustments?: PlanAdjustment[];
  progressionMetrics?: ProgressionMetrics;
  /** Up to 10 recent sessions for the side-drawer history view. */
  sessionHistory?: HistorySession[];
}

export interface LoggedSet {
  weight: number;
  reps: number;
  rir: number;
  plate45?: number;
  plate35?: number;
  plate25?: number;
  plate10?: number;
  plate5?: number;
  plate2_5?: number;
  sled?: number;
  plateData?: PlateBreakdown;
  /** Client-generated id for undo; not sent to Sheets */
  clientId?: string;
}

export interface SessionExercise {
  name: string;
  /** Session-only exercise name override used for swap substitutions */
  activeName?: string;
  targetSets: number;
  targetRepRange: string;
  /** @deprecated use targetRepRange; present only for sessions loaded from localStorage */
  targetReps?: number;
  /** @default "weight" */
  inputMode?: 'weight' | 'plates';
  sets: LoggedSet[];
  completed: boolean;
  /** Note for this exercise only; the day-level note lives on the session. */
  note?: string;
}

export interface LiftSession {
  activityType: 'Lift';
  split: string;
  day: string;
  exercises: SessionExercise[];
  notes?: string;
  startedAt: string;
  /** The split's progression method ('van' when missing, as in sessions saved before it existed). */
  progressionMethod?: string;
}

export type EnduranceActivityType = 'Run' | 'Bike' | 'Swim';

export interface EnduranceSession {
  activityType: EnduranceActivityType;
  distance: number;
  minutes: number;
  seconds: number;
  totalSeconds: number;
  derivedMetric: number;
  rpe: number;
  notes?: string;
  startedAt: string;
}

export type ActiveSession = LiftSession | EnduranceSession;
