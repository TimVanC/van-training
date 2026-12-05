import type { VercelRequest, VercelResponse } from '@vercel/node';
import { createClient } from '@supabase/supabase-js';
import { buildProgressionPlan } from '../src/lib/progression.js';
import { toProgressionMethod } from '../src/lib/progressionMethods.js';
import type { PerformedSet, PlanAdjustment, ProgressionPhase } from '../src/lib/progression.js';
import {
  fatigueByOccurrence,
  orderExercises,
  upstreamFatigue,
  upstreamOf,
  type ExerciseLog,
  type FatigueReport,
  type OrderedSessionLog,
} from '../src/lib/fatigue.js';
import { exerciseProfile } from '../src/lib/muscles.js';
import { loadProgramOrder } from './_lib/exerciseOrder.js';

interface RecentLiftEntry {
  weight: string | number;
  reps: string | number;
  rir: string | number;
  plateBreakdown?: { plate45: number; plate35: number; plate25: number; plate10: number; plate5: number; plate2_5: number; sled: number };
}

interface HistorySession {
  date: string;
  sets: RecentLiftEntry[];
  /** Note written for this exercise in that session. */
  note?: string;
}

interface RecommendedPlanSet {
  setNumber: number;
  weight: number;
  targetReps: number;
  targetRIR: number;
}

interface ProgressionMetrics {
  lastTopSetWeight?: number;
  lastTopSetReps?: number;
  estimatedOneRepMax?: number;
  totalReps?: number;
}

interface SessionJoinRow {
  id: string;
  user_id: string;
  date: string;
  workout_id?: string | null;
  notes?: string | null;
}

interface LiftSetQueryRow {
  session_id: string;
  exercise_name?: string;
  set_number?: unknown;
  weight: unknown;
  reps: unknown;
  rir: unknown;
  plate_data?: unknown;
  created_at: unknown;
}

function toDateOnly(isoOrDate: unknown): string | undefined {
  const value = String(isoOrDate ?? '').trim();
  if (!value) return undefined;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return undefined;
  return parsed.toISOString().slice(0, 10);
}

function toFiniteNumber(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function computeEstimatedOneRepMax(weight: number, reps: number): number | undefined {
  if (!Number.isFinite(weight) || weight <= 0 || !Number.isFinite(reps) || reps <= 0) return undefined;
  return Number((weight * (1 + reps / 30)).toFixed(1));
}

function parsePlateData(value: unknown):
  | { plate45: number; plate35: number; plate25: number; plate10: number; plate5: number; plate2_5: number; sled: number }
  | undefined {
  let source: unknown = value;
  if (typeof source === 'string') {
    const trimmed = source.trim();
    if (!trimmed) return undefined;
    try {
      source = JSON.parse(trimmed);
    } catch {
      return undefined;
    }
  }
  if (source === null || typeof source !== 'object') return undefined;
  const o = source as Record<string, unknown>;
  const plate45 = Number(o['45'] ?? o.plate45 ?? 0);
  const plate35 = Number(o['35'] ?? o.plate35 ?? 0);
  const plate25 = Number(o['25'] ?? o.plate25 ?? 0);
  const plate10 = Number(o['10'] ?? o.plate10 ?? 0);
  const plate5 = Number(o['5'] ?? o.plate5 ?? 0);
  const plate2_5 = Number(o['2.5'] ?? o.plate2_5 ?? 0);
  const sled = Number(o.sled ?? 0);
  if (
    !Number.isFinite(plate45) ||
    !Number.isFinite(plate35) ||
    !Number.isFinite(plate25) ||
    !Number.isFinite(plate10) ||
    !Number.isFinite(plate5) ||
    !Number.isFinite(plate2_5) ||
    !Number.isFinite(sled) ||
    plate45 < 0 ||
    plate35 < 0 ||
    plate25 < 0 ||
    plate10 < 0 ||
    plate5 < 0 ||
    plate2_5 < 0 ||
    sled < 0
  ) {
    return undefined;
  }
  return { plate45, plate35, plate25, plate10, plate5, plate2_5, sled };
}

function isMissingColumnError(error: unknown, columnName: string): boolean {
  if (!error || typeof error !== 'object') return false;
  const e = error as { message?: unknown; details?: unknown };
  const message = String(e.message ?? '');
  const details = String(e.details ?? '');
  return message.includes(columnName) || details.includes(columnName);
}

async function fetchLiftRows(
  supabase: ReturnType<typeof createClient>,
  sessionId: string,
  exerciseName: string,
  includePlateData: boolean,
  orderBySetNumber: boolean,
): Promise<{ data: LiftSetQueryRow[] | null; error: unknown }> {
  const baseCols = includePlateData
    ? 'session_id,exercise_name,set_number,weight,reps,rir,plate_data,created_at'
    : 'session_id,exercise_name,set_number,weight,reps,rir,created_at';
  const fallbackCols = includePlateData
    ? 'session_id,exercise_name,weight,reps,rir,plate_data,created_at'
    : 'session_id,exercise_name,weight,reps,rir,created_at';
  const selectCols = orderBySetNumber ? baseCols : fallbackCols;
  const orderBy = orderBySetNumber ? 'set_number' : 'created_at';

  const query = supabase
    .from('lift_sets')
    .select(selectCols)
    .eq('session_id', sessionId)
    .eq('exercise_name', exerciseName)
    .order(orderBy, { ascending: true });
  const result = await query;

  return { data: (result.data ?? null) as LiftSetQueryRow[] | null, error: result.error };
}

async function fetchRecentSessions(
  supabase: ReturnType<typeof createClient>,
  userId: string,
  exerciseName: string,
  includeNotes: boolean,
  limit = 2,
): Promise<{ data: SessionJoinRow[]; error: unknown }> {
  const sessionCols = includeNotes ? 'id,date,workout_id,notes' : 'id,date,workout_id';
  const result = await supabase
    .from('sessions')
    .select(`${sessionCols},lift_sets!inner(exercise_name)`)
    .eq('user_id', userId)
    .eq('lift_sets.exercise_name', exerciseName)
    .order('date', { ascending: false })
    .limit(limit);

  return {
    data: (result.data ?? []) as SessionJoinRow[],
    error: result.error,
  };
}

/**
 * Per-exercise notes for a set of sessions, keyed by session id. Notes are
 * additive, so a failure (including the table not existing yet) yields an
 * empty map rather than an error.
 */
async function fetchExerciseNotes(
  supabase: ReturnType<typeof createClient>,
  sessionIds: string[],
  exerciseName: string,
): Promise<Map<string, string>> {
  const notes = new Map<string, string>();
  if (sessionIds.length === 0) return notes;
  const result = await supabase
    .from('session_exercise_notes')
    .select('session_id, note')
    .in('session_id', sessionIds)
    .eq('exercise_name', exerciseName);
  if (result.error) {
    console.error('Failed to load exercise notes:', result.error);
    return notes;
  }
  for (const row of (result.data ?? []) as Array<{ session_id: string; note: string | null }>) {
    const note = String(row.note ?? '').trim();
    if (note) notes.set(row.session_id, note);
  }
  return notes;
}

/**
 * Fetch lift rows for one session with the same column-fallback chain used
 * for the latest/previous session queries. Throws on a genuine error so the
 * caller can decide how to surface it.
 */
async function fetchLiftRowsWithFallback(
  supabase: ReturnType<typeof createClient>,
  sessionId: string,
  exerciseName: string,
): Promise<LiftSetQueryRow[]> {
  let result = await fetchLiftRows(supabase, sessionId, exerciseName, true, true);
  if (result.error && isMissingColumnError(result.error, 'set_number')) {
    result = await fetchLiftRows(supabase, sessionId, exerciseName, true, false);
  }
  if (result.error && isMissingColumnError(result.error, 'plate_data')) {
    result = await fetchLiftRows(supabase, sessionId, exerciseName, false, true);
  }
  if (result.error && isMissingColumnError(result.error, 'set_number')) {
    result = await fetchLiftRows(supabase, sessionId, exerciseName, false, false);
  }
  if (result.error) throw result.error;
  return result.data ?? [];
}

function parseRepRange(
  value: unknown,
): { min: number; max: number } | undefined {
  const raw = String(value ?? '').trim();
  if (!raw) return undefined;
  const matched = raw.match(/(\d+)\s*-\s*(\d+)/);
  if (matched) {
    const min = Number(matched[1]);
    const max = Number(matched[2]);
    if (!Number.isFinite(min) || !Number.isFinite(max) || min <= 0 || max <= 0) return undefined;
    return min <= max ? { min, max } : { min: max, max: min };
  }
  const single = Number(raw);
  if (!Number.isFinite(single) || single <= 0) return undefined;
  return { min: single, max: single };
}

/**
 * Exercises already logged in today's in-progress workout, sent by the client
 * as JSON: [{ e: exerciseName, s: [[weight, reps, rir], ...] }, ...].
 */
function parseTodayUpstream(value: unknown, targetExercise: string): ExerciseLog[] {
  if (typeof value !== 'string' || !value.trim()) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const target = targetExercise.trim().toLowerCase();
  const logs: ExerciseLog[] = [];
  for (const item of parsed.slice(0, 20)) {
    if (!item || typeof item !== 'object') continue;
    const o = item as { e?: unknown; s?: unknown };
    const exerciseName = String(o.e ?? '').trim();
    if (!exerciseName || exerciseName.toLowerCase() === target || !Array.isArray(o.s)) continue;
    const sets: PerformedSet[] = [];
    for (const raw of o.s.slice(0, 20)) {
      if (!Array.isArray(raw)) continue;
      const weight = toFiniteNumber(raw[0]);
      const reps = toFiniteNumber(raw[1]);
      if (reps <= 0) continue;
      sets.push({ weight, reps, rir: toProgressionRir(raw[2]) });
    }
    if (sets.length > 0) logs.push({ exerciseName, sets });
  }
  return logs;
}

/**
 * Upstream fatigue for each history session (aligned with `sessions`, most
 * recent first) and for today's attempt. Lift rows don't record exercise
 * order, so the day's program order stands in for it.
 */
async function loadFatigueContext(
  supabase: ReturnType<typeof createClient>,
  userId: string,
  exerciseName: string,
  sessions: SessionJoinRow[],
  todayUpstream: ExerciseLog[],
): Promise<{ historyFatigue: number[]; todayFatigue?: FatigueReport }> {
  const ids = sessions.map((s) => s.id);
  if (ids.length === 0) return { historyFatigue: [] };

  const [rowsResult, programOrder] = await Promise.all([
    supabase
      .from('lift_sets')
      .select('session_id,exercise_name,set_number,weight,reps,rir')
      .in('session_id', ids)
      .order('set_number', { ascending: true }),
    loadProgramOrder(supabase, userId, sessions.map((s) => s.workout_id ?? '')),
  ]);
  if (rowsResult.error) throw rowsResult.error;

  const bySession = new Map<string, Map<string, ExerciseLog>>();
  for (const row of (rowsResult.data ?? []) as LiftSetQueryRow[]) {
    const name = String(row.exercise_name ?? '').trim();
    if (!name) continue;
    const logs = bySession.get(row.session_id) ?? new Map<string, ExerciseLog>();
    const log = logs.get(name) ?? { exerciseName: name, sets: [] };
    log.sets.push({ weight: toFiniteNumber(row.weight), reps: toFiniteNumber(row.reps), rir: toProgressionRir(row.rir) });
    logs.set(name, log);
    bySession.set(row.session_id, logs);
  }

  const ordered: OrderedSessionLog[] = sessions
    .map((s) => ({
      id: s.id,
      date: s.date,
      exercises: orderExercises(
        [...(bySession.get(s.id)?.values() ?? [])],
        programOrder.get(s.workout_id ?? '') ?? new Map<string, number>(),
      ),
    }))
    .reverse(); // oldest first
  const byOccurrence = fatigueByOccurrence(ordered);
  const key = exerciseName.trim().toLowerCase();
  const historyFatigue = sessions.map((s) => byOccurrence.get(s.id)?.get(key) ?? 0);

  // Today vs the last time this exercise was trained. If its place in that
  // session is unknown, there's nothing fair to compare against.
  const latest = ordered[ordered.length - 1];
  const previousUpstream = latest ? upstreamOf(latest, exerciseName) : null;
  const todayFatigue =
    todayUpstream.length > 0 && previousUpstream
      ? upstreamFatigue(exerciseName, todayUpstream, previousUpstream)
      : undefined;
  return { historyFatigue, todayFatigue };
}

/** An exercise counts as training a muscle when it credits it at least this much. */
const TRAINS_MUSCLE = 0.5;

/**
 * Days since the exercise's main muscle was last trained by anything, looking
 * at sessions since the exercise itself was last done (other curls keep
 * hammer curls' biceps from detraining).
 */
async function loadLayoff(
  supabase: ReturnType<typeof createClient>,
  userId: string,
  exerciseName: string,
  lastDoneAt: string,
): Promise<{ days: number; muscle: string } | undefined> {
  const muscle = exerciseProfile(exerciseName)?.primary;
  if (!muscle) return undefined;

  const sessionsResult = await supabase
    .from('sessions')
    .select('id,date')
    .eq('user_id', userId)
    .gt('date', lastDoneAt);
  if (sessionsResult.error) throw sessionsResult.error;
  const later = (sessionsResult.data ?? []) as Array<{ id: string; date: string }>;

  let lastTrained = lastDoneAt;
  if (later.length > 0) {
    const namesResult = await supabase
      .from('lift_sets')
      .select('session_id,exercise_name')
      .in('session_id', later.map((x) => x.id));
    if (namesResult.error) throw namesResult.error;
    const trainedIn = new Set(
      ((namesResult.data ?? []) as Array<{ session_id: string; exercise_name: string | null }>)
        .filter((r) => (exerciseProfile(String(r.exercise_name ?? ''))?.load[muscle] ?? 0) >= TRAINS_MUSCLE)
        .map((r) => r.session_id),
    );
    for (const x of later) if (trainedIn.has(x.id) && x.date > lastTrained) lastTrained = x.date;
  }

  const days = (Date.now() - Date.parse(lastTrained)) / 86_400_000;
  return Number.isFinite(days) ? { days, muscle } : undefined;
}

/** RIR for progression decisions: missing/invalid values are treated as 1. */
function toProgressionRir(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : 1;
}

export default async function handler(
  req: VercelRequest,
  res: VercelResponse,
): Promise<void> {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');

  if (req.method !== 'GET') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  try {
    const exerciseName = typeof req.query.exercise === 'string' ? req.query.exercise.trim() : '';
    if (!exerciseName) {
      res.status(400).json({ error: 'Missing exercise query parameter' });
      return;
    }
    const requestedTargetSets =
      typeof req.query.targetSets === 'string' ? Number(req.query.targetSets) : Number.NaN;
    const targetSets =
      Number.isFinite(requestedTargetSets) && requestedTargetSets > 0
        ? Math.floor(requestedTargetSets)
        : 3;
    const repRange = parseRepRange(req.query.repRange);
    const method = toProgressionMethod(req.query.method);

    const supabaseUrl = process.env.SUPABASE_URL;
    const supabaseServiceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!supabaseUrl || !supabaseServiceRoleKey) {
      throw new Error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY');
    }

    const supabase = createClient(supabaseUrl, supabaseServiceRoleKey);
    const authHeader = req.headers.authorization ?? '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token) {
      res.status(401).json({ error: 'Missing Authorization token' });
      return;
    }

    const authResult = await supabase.auth.getUser(token);
    if (authResult.error || !authResult.data.user) {
      res.status(401).json({ error: 'Invalid or expired token' });
      return;
    }
    const userId = authResult.data.user.id;

    let lastTrained: string | undefined;
    let sets: RecentLiftEntry[] = [];
    let previousNote: string | undefined;
    let previousExerciseNote: string | undefined;
    let recommendedPlan: RecommendedPlanSet[] | null = null;
    let progressionMetrics: ProgressionMetrics | undefined;
    let sessionHistory: HistorySession[] = [];
    /** Session id behind each sessionHistory entry, for attaching notes and fatigue. */
    const historySessionIds: string[] = [];
    let historySessionRows: SessionJoinRow[] = [];

    let recentSessionsResult = await fetchRecentSessions(supabase, userId, exerciseName, true);
    if (recentSessionsResult.error && isMissingColumnError(recentSessionsResult.error, 'notes')) {
      recentSessionsResult = await fetchRecentSessions(supabase, userId, exerciseName, false);
    }
    if (recentSessionsResult.error) throw recentSessionsResult.error;

    const recentSessions = recentSessionsResult.data;
    const latestSession = recentSessions[0];
    if (latestSession) {
      lastTrained = toDateOnly(latestSession.date);
      const latestNote = String(latestSession.notes ?? '').trim();
      previousNote = latestNote || undefined;

      let rowsResult = await fetchLiftRows(supabase, latestSession.id, exerciseName, true, true);
      if (rowsResult.error && isMissingColumnError(rowsResult.error, 'set_number')) {
        rowsResult = await fetchLiftRows(supabase, latestSession.id, exerciseName, true, false);
      }
      if (rowsResult.error && isMissingColumnError(rowsResult.error, 'plate_data')) {
        rowsResult = await fetchLiftRows(supabase, latestSession.id, exerciseName, false, true);
      }
      if (rowsResult.error && isMissingColumnError(rowsResult.error, 'set_number')) {
        rowsResult = await fetchLiftRows(supabase, latestSession.id, exerciseName, false, false);
      }
      if (rowsResult.error) throw rowsResult.error;

      const latestSessionRows = rowsResult.data ?? [];
      if (latestSessionRows.length > 0) {
        sets = latestSessionRows
          .map((row) => ({
            weight: toFiniteNumber(row.weight),
            reps: toFiniteNumber(row.reps),
            rir: toFiniteNumber(row.rir),
            plateBreakdown: parsePlateData(row.plate_data),
          }))
          .slice(0, targetSets);

        const topSetWeight = toFiniteNumber(latestSessionRows[0].weight);
        const topSetReps = toFiniteNumber(latestSessionRows[0].reps);
        const totalReps = latestSessionRows.reduce((sum, row) => sum + toFiniteNumber(row.reps), 0);
        progressionMetrics = {
          ...(topSetWeight > 0 ? { lastTopSetWeight: topSetWeight } : {}),
          ...(topSetReps > 0 ? { lastTopSetReps: topSetReps } : {}),
          ...(topSetWeight > 0 && topSetReps > 0
            ? { estimatedOneRepMax: computeEstimatedOneRepMax(topSetWeight, topSetReps) }
            : {}),
          totalReps,
        };
      }

    }

    try {
      const historySessionsResult = await fetchRecentSessions(supabase, userId, exerciseName, false, 10);
      if (historySessionsResult.error) throw historySessionsResult.error;

      const historySessions = historySessionsResult.data.slice(0, 10);
      historySessionRows = historySessions;
      const historyEntries = await Promise.all(
        historySessions.map(async (sessionRow) => {
          const dateOnly = toDateOnly(sessionRow.date);
          if (!dateOnly) return null;
          const rows = await fetchLiftRowsWithFallback(supabase, sessionRow.id, exerciseName);
          if (rows.length === 0) return null;
          const entry: HistorySession = {
            date: dateOnly,
            sets: rows.map((row) => ({
              weight: toFiniteNumber(row.weight),
              reps: toFiniteNumber(row.reps),
              rir: toFiniteNumber(row.rir),
              plateBreakdown: parsePlateData(row.plate_data),
            })),
          };
          return { sessionId: sessionRow.id, entry };
        }),
      );
      for (const item of historyEntries) {
        if (!item) continue;
        sessionHistory.push(item.entry);
        historySessionIds.push(item.sessionId);
      }
    } catch (historyError) {
      // History is additive — never fail the whole request if it can't load.
      console.error('Failed to load session history:', historyError);
      sessionHistory = [];
      historySessionIds.length = 0;
    }

    // Per-exercise notes for the latest session and each history entry.
    const noteSessionIds = [...new Set([...(latestSession ? [latestSession.id] : []), ...historySessionIds])];
    const exerciseNotes = await fetchExerciseNotes(supabase, noteSessionIds, exerciseName);
    if (latestSession) previousExerciseNote = exerciseNotes.get(latestSession.id);
    sessionHistory = sessionHistory.map((entry, i) => {
      const note = exerciseNotes.get(historySessionIds[i] ?? '');
      return note ? { ...entry, note } : entry;
    });

    // The progression engine reads the ladder position straight from history
    // (most recent session first) — no stored state needed.
    let planPhase: ProgressionPhase | undefined;
    let planRationale: string | undefined;
    let planAdjustments: PlanAdjustment[] | undefined;
    if (sessionHistory.length > 0) {
      // Fatigue from earlier exercises is additive context — the plan still
      // works without it.
      let historyFatigue: number[] | undefined;
      let todayFatigue: FatigueReport | undefined;
      try {
        const context = await loadFatigueContext(
          supabase,
          userId,
          exerciseName,
          historySessionRows,
          parseTodayUpstream(req.query.today, exerciseName),
        );
        const fatigueById = new Map(historySessionRows.map((row, i) => [row.id, context.historyFatigue[i] ?? 0]));
        historyFatigue = historySessionIds.map((id) => fatigueById.get(id) ?? 0);
        todayFatigue = context.todayFatigue;
      } catch (fatigueError) {
        console.error('Failed to load fatigue context:', fatigueError);
      }

      let layoff: { days: number; muscle: string } | undefined;
      try {
        if (latestSession) layoff = await loadLayoff(supabase, userId, exerciseName, latestSession.date);
      } catch (layoffError) {
        console.error('Failed to load layoff context:', layoffError);
      }

      const plan = buildProgressionPlan({
        exerciseName,
        history: sessionHistory.map((entry) =>
          entry.sets.map((set) => ({
            weight: toFiniteNumber(set.weight),
            reps: toFiniteNumber(set.reps),
            rir: toProgressionRir(set.rir),
          })),
        ),
        repRange,
        targetSets,
        historyFatigue,
        todayFatigue,
        layoff,
        method,
      });
      if (plan) {
        recommendedPlan = plan.sets;
        planPhase = plan.phase;
        planRationale = plan.rationale;
        planAdjustments = plan.adjustments;
      }
    }

    res.status(200).json({
      lastTrained,
      sets,
      previousNote,
      previousExerciseNote,
      recommendedPlan,
      planPhase,
      planRationale,
      planAdjustments,
      progressionMetrics,
      sessionHistory,
    });
  } catch (error) {
    console.error('Error in getRecentLifts:', error);
    res.status(500).json({ error: 'Internal Server Error' });
  }
}
