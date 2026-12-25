import type { VercelRequest, VercelResponse } from '@vercel/node';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { isConnectableApp, isImportSplit, linkedSplit } from '../../src/lib/connectedApps.js';
import { challengeFor, hashSecret, MAX_SESSIONS, newSecret, readFrom, setsPerExercise } from '../_lib/connectedApps.js';

interface ExerciseRow {
  sets: number;
  rep_range: string;
  order_index: number;
  exercises: { name: string } | null;
}

interface SplitRow {
  id: string;
  name: string;
  is_preferred: boolean;
  workouts: Array<{ name: string; order_index: number; workout_exercises: ExerciseRow[] | null }> | null;
}

interface SessionRow {
  id: string;
  date: string;
  created_at: string;
  workouts: { name: string; splits: { name: string } | null } | null;
  lift_sets: Array<{ rir: number | string | null; exercise_name: string | null }> | null;
}

function serviceClient(): SupabaseClient {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY');
  return createClient(url, key);
}

interface Link {
  id: string;
  user_id: string;
  split_id: string | null;
  created_at: string;
}

const byOrder = (a: { order_index: number }, b: { order_index: number }): number => a.order_index - b.order_index;

/** Trade a one-time code for a key. The code is gone after the first try. */
async function exchange(supabase: SupabaseClient, body: Record<string, unknown>): Promise<string | null> {
  const { code, codeVerifier, app } = body;
  if (typeof code !== 'string' || typeof codeVerifier !== 'string' || !isConnectableApp(app)) return null;
  const { data, error } = await supabase
    .from('connected_app_codes')
    .delete()
    .eq('code_hash', hashSecret(code))
    .select('user_id, app, code_challenge, split_id, expires_at')
    .maybeSingle();
  if (error) throw error;
  if (
    !data ||
    data.app !== app ||
    data.code_challenge !== challengeFor(codeVerifier) ||
    new Date(data.expires_at) < new Date()
  ) {
    return null;
  }
  const token = newSecret();
  // One link per user and app: linking again retires the old key.
  const saved = await supabase
    .from('connected_apps')
    .upsert(
      {
        user_id: data.user_id,
        app,
        token_hash: hashSecret(token),
        split_id: data.split_id,
        created_at: new Date().toISOString(),
        last_used_at: null,
      },
      { onConflict: 'user_id,app' },
    );
  if (saved.error) throw saved.error;
  return token;
}

/** What the page said the app may read, and nothing more. */
async function readTraining(supabase: SupabaseClient, link: Link, since: unknown): Promise<unknown> {
  const userId = link.user_id;
  const from = readFrom(since, new Date());
  const [splits, sessions] = await Promise.all([
    supabase
      .from('splits')
      .select(
        'id, name, is_preferred, workouts ( name, order_index, workout_exercises ( sets, rep_range, order_index, exercises ( name ) ) )',
      )
      .eq('user_id', userId)
      .order('created_at', { ascending: true }),
    supabase
      .from('sessions')
      .select('id, date, created_at, workouts ( name, splits ( name ) ), lift_sets ( rir, exercise_name )')
      .eq('user_id', userId)
      .gte('date', from.toISOString())
      .order('date', { ascending: false })
      .order('created_at', { referencedTable: 'lift_sets', ascending: true })
      .limit(MAX_SESSIONS),
  ]);
  if (splits.error) throw splits.error;
  if (sessions.error) throw sessions.error;

  const rows = (sessions.data as unknown as SessionRow[]).reverse();
  const own = (splits.data as unknown as SplitRow[])
    .filter((split) => !isImportSplit(split.name))
    .map((split) => ({ id: split.id, name: split.name, isPreferred: split.is_preferred, days: split.workouts ?? [] }));
  const active = linkedSplit(
    own,
    link.split_id,
    link.created_at,
    rows.map((row) => ({ splitName: row.workouts?.splits?.name ?? '', savedAt: row.created_at })),
  );

  return {
    from: from.toISOString(),
    // With more than fits, the oldest are missing.
    isComplete: rows.length < MAX_SESSIONS,
    split: active
      ? {
          name: active.name,
          days: [...active.days].sort(byOrder).map((day) => ({
            name: day.name,
            exercises: [...(day.workout_exercises ?? [])].sort(byOrder).flatMap((item) =>
              item.exercises ? [{ name: item.exercises.name, sets: item.sets, reps: item.rep_range }] : [],
            ),
          })),
        }
      : null,
    sessions: rows.map((row) => {
      const sets = row.lift_sets ?? [];
      const rirs = sets.map((set) => Number(set.rir ?? Number.NaN)).filter(Number.isFinite);
      return {
        id: row.id,
        name: row.workouts?.name ?? 'Workout',
        openedAt: row.date,
        savedAt: row.created_at,
        sets: sets.length,
        exercises: setsPerExercise(sets.map((set) => set.exercise_name)),
        averageRir: rirs.length > 0 ? Math.round((rirs.reduce((sum, rir) => sum + rir, 0) / rirs.length) * 10) / 10 : null,
      };
    }),
  };
}

/**
 * The linked app's side, called by its server.
 * POST { action: 'exchange', app, code, codeVerifier }: { token }
 * POST { action: 'training', since } with the key as Bearer: split and workouts
 * POST { action: 'revoke' } with the key as Bearer: ends the link
 */
export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  try {
    const supabase = serviceClient();
    const body = (req.body ?? {}) as Record<string, unknown>;

    if (body.action === 'exchange') {
      const token = await exchange(supabase, body);
      if (!token) {
        res.status(400).json({ error: 'invalid_code' });
        return;
      }
      res.status(200).json({ token });
      return;
    }

    const header = req.headers.authorization ?? '';
    const key = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
    const { data: link, error } = key
      ? await supabase.from('connected_apps').select('id, user_id, split_id, created_at').eq('token_hash', hashSecret(key)).maybeSingle()
      : { data: null, error: null };
    if (error) throw error;
    if (!link) {
      res.status(401).json({ error: 'not_linked' });
      return;
    }

    if (body.action === 'revoke') {
      const removed = await supabase.from('connected_apps').delete().eq('id', link.id);
      if (removed.error) throw removed.error;
      res.status(200).json({ revoked: true });
      return;
    }
    if (body.action === 'training') {
      const training = await readTraining(supabase, link as Link, body.since);
      await supabase.from('connected_apps').update({ last_used_at: new Date().toISOString() }).eq('id', link.id);
      res.status(200).json(training);
      return;
    }
    res.status(400).json({ error: 'Unknown action' });
  } catch (error) {
    console.error('Error in appLink:', error);
    res.status(500).json({ error: 'Internal Server Error' });
  }
}
