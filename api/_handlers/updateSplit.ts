import type { VercelRequest, VercelResponse } from '@vercel/node';
import { authenticate } from '../_lib/auth.js';
import { exerciseKey, resolveDraftExercises } from '../_lib/splitRows.js';
import { sanitizeSplitDraft } from '../../src/lib/splitDraft.js';
import { toProgressionMethod } from '../../src/lib/progressionMethods.js';

interface WorkoutRow {
  id: string;
  name: string;
  order_index: number;
}

interface LinkRow {
  workout_id: string;
  exercise_id: string;
  input_mode: string | null;
}

/**
 * Save edits to one of the caller's existing splits: name, progression
 * method, days (renamed, reordered, added, removed) and each day's exercises.
 * Days keep their workout rows so history stays attached. A day that has
 * logged workouts can't be removed (sessions reference it); the editor says
 * so instead of orphaning anything. Only the caller's own split is touched.
 */
export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  try {
    const auth = await authenticate(req);
    if (!auth.ok) {
      res.status(auth.status).json({ error: auth.message });
      return;
    }
    const { supabase, userId } = auth;

    const body = (req.body ?? {}) as { splitId?: unknown; draft?: unknown };
    const splitId = typeof body.splitId === 'string' ? body.splitId : '';
    if (!splitId) {
      res.status(400).json({ error: 'Which split?' });
      return;
    }
    const cleaned = sanitizeSplitDraft(body.draft);
    if ('error' in cleaned) {
      res.status(400).json({ error: cleaned.error });
      return;
    }
    const { draft } = cleaned;

    const { data: split, error: splitError } = await supabase
      .from('splits')
      .select('id, name')
      .eq('id', splitId)
      .eq('user_id', userId)
      .maybeSingle();
    if (splitError) throw splitError;
    if (!split) {
      res.status(404).json({ error: "That split isn't yours or no longer exists." });
      return;
    }

    const { data: others, error: othersError } = await supabase
      .from('splits')
      .select('id, name')
      .eq('user_id', userId)
      .neq('id', splitId);
    if (othersError) throw othersError;
    if (((others ?? []) as Array<{ name: string }>).some((s) => exerciseKey(s.name) === exerciseKey(draft.name))) {
      res.status(400).json({ error: `You already have a split called "${draft.name}".` });
      return;
    }

    const { data: workoutRows, error: workoutsError } = await supabase
      .from('workouts')
      .select('id, name, order_index')
      .eq('split_id', splitId);
    if (workoutsError) throw workoutsError;
    const existing = new Map(((workoutRows ?? []) as WorkoutRow[]).map((w) => [w.id, w]));

    // Day ids that aren't this split's are treated as new days.
    const days = draft.days.map((d) => (d.id && existing.has(d.id) ? d : { ...d, id: undefined }));
    const keptIds = new Set(days.map((d) => d.id).filter((id): id is string => Boolean(id)));
    const removedIds = [...existing.keys()].filter((id) => !keptIds.has(id));

    if (removedIds.length > 0) {
      const { data: trained, error: trainedError } = await supabase
        .from('sessions')
        .select('workout_id')
        .in('workout_id', removedIds)
        .limit(1);
      if (trainedError) throw trainedError;
      const hit = (trained ?? [])[0] as { workout_id: string } | undefined;
      if (hit) {
        const name = existing.get(hit.workout_id)?.name ?? 'That day';
        res.status(400).json({
          error: `"${name}" has logged workouts, so it can't be removed. Keep it in the split (you can rename it or move it last).`,
        });
        return;
      }
    }

    const resolved = await resolveDraftExercises(supabase, draft);
    if ('error' in resolved) {
      res.status(400).json({ error: resolved.error });
      return;
    }
    const { byName } = resolved;

    // Per-day input-mode overrides (plates vs weight) survive the rewrite.
    const keptList = [...keptIds];
    const overrides = new Map<string, string>();
    if (keptList.length > 0) {
      const { data: oldLinks, error: oldLinksError } = await supabase
        .from('workout_exercises')
        .select('workout_id, exercise_id, input_mode')
        .in('workout_id', keptList);
      if (oldLinksError) throw oldLinksError;
      for (const row of (oldLinks ?? []) as LinkRow[]) {
        if (row.input_mode) overrides.set(`${row.workout_id}:${row.exercise_id}`, row.input_mode);
      }
    }

    // ---- Writes. Validation is done; from here each step is a plain row change.
    const { error: renameError } = await supabase
      .from('splits')
      .update({ name: draft.name, progression_method: toProgressionMethod(draft.progressionMethod) })
      .eq('id', splitId);
    if (renameError) throw renameError;

    if (removedIds.length > 0) {
      const { error: removeError } = await supabase.from('workouts').delete().in('id', removedIds);
      if (removeError) throw removeError;
    }

    // Park kept days on negative positions so reordering never collides with
    // the (split_id, order_index) unique index, then place everything.
    for (const [i, id] of keptList.entries()) {
      const { error } = await supabase.from('workouts').update({ order_index: -(i + 1) }).eq('id', id);
      if (error) throw error;
    }

    const workoutIdByDay: string[] = [];
    for (const [i, day] of days.entries()) {
      const order = i + 1;
      if (day.id) {
        const { error } = await supabase.from('workouts').update({ name: day.name, order_index: order }).eq('id', day.id);
        if (error) throw error;
        workoutIdByDay.push(day.id);
      } else {
        const { data: created, error } = await supabase
          .from('workouts')
          .insert({ split_id: splitId, name: day.name, order_index: order })
          .select('id')
          .single();
        if (error || !created) throw error ?? new Error('Failed to add a day');
        workoutIdByDay.push((created as { id: string }).id);
      }
    }

    if (keptList.length > 0) {
      const { error: clearError } = await supabase.from('workout_exercises').delete().in('workout_id', keptList);
      if (clearError) throw clearError;
    }

    const links = days.flatMap((day, i) =>
      day.exercises.map((ex, j) => {
        const exerciseId = byName.get(exerciseKey(ex.name))?.id;
        const workoutId = workoutIdByDay[i];
        const override = overrides.get(`${workoutId}:${exerciseId}`);
        return {
          workout_id: workoutId,
          exercise_id: exerciseId,
          sets: ex.sets,
          rep_range: ex.repRange,
          order_index: j + 1,
          ...(override ? { input_mode: override } : {}),
        };
      }),
    );
    if (links.some((l) => !l.workout_id || !l.exercise_id)) throw new Error('Failed to resolve split rows');
    const { error: linksError } = await supabase.from('workout_exercises').insert(links);
    if (linksError) throw linksError;

    res.status(200).json({ splitName: draft.name });
  } catch (error) {
    console.error('Error in updateSplit:', error);
    res.status(500).json({ error: "Couldn't save your changes. Try again." });
  }
}
