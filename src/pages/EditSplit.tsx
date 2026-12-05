import { useEffect, useState } from 'react';
import ChatScreen from '../components/coach/ChatScreen';
import { useNavigate, useParams } from 'react-router-dom';
import SplitEditor from '../components/split/SplitEditor';
import { invalidateDashboardCache } from '../hooks/useDashboardData';
import { invalidateExerciseCatalog, useExerciseCatalog } from '../hooks/useExerciseCatalog';
import { toProgressionMethod } from '../lib/progressionMethods.js';
import { sanitizeSplitDraft, type SplitDraft } from '../lib/splitDraft.js';
import { postCoachJson } from '../utils/coachApi';
import { supabase } from '../utils/supabaseClient';

function IconChevronLeft(): React.JSX.Element {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <polyline points="15 18 9 12 15 6" />
    </svg>
  );
}

interface LinkRow {
  workout_id: string;
  sets: number;
  rep_range: string;
  order_index: number;
  exercises: { name: string } | { name: string }[] | null;
}

interface Loaded {
  draft: SplitDraft;
  /** Days with logged workouts: they can't be removed. */
  locked: Set<string>;
}

async function loadSplit(splitId: string): Promise<Loaded | null> {
  const user = await supabase.auth.getUser();
  const userId = user.data.user?.id;
  if (!userId) return null;

  const split = await supabase
    .from('splits')
    .select('id, name, progression_method')
    .eq('id', splitId)
    .eq('user_id', userId)
    .maybeSingle();
  if (!split.data) return null;

  const workouts = await supabase.from('workouts').select('id, name, order_index').eq('split_id', splitId).order('order_index');
  const days = (workouts.data ?? []) as Array<{ id: string; name: string; order_index: number }>;
  const ids = days.map((d) => d.id);

  const [links, trained] = await Promise.all([
    ids.length
      ? supabase.from('workout_exercises').select('workout_id, sets, rep_range, order_index, exercises ( name )').in('workout_id', ids).order('order_index')
      : Promise.resolve({ data: [] as LinkRow[] }),
    ids.length ? supabase.from('sessions').select('workout_id').eq('user_id', userId).in('workout_id', ids) : Promise.resolve({ data: [] as Array<{ workout_id: string }> }),
  ]);

  const byWorkout = new Map<string, LinkRow[]>();
  for (const row of (links.data ?? []) as LinkRow[]) {
    const list = byWorkout.get(row.workout_id) ?? [];
    list.push(row);
    byWorkout.set(row.workout_id, list);
  }

  return {
    draft: {
      name: split.data.name as string,
      progressionMethod: toProgressionMethod(split.data.progression_method),
      days: days.map((d) => ({
        id: d.id,
        name: d.name,
        exercises: (byWorkout.get(d.id) ?? [])
          .sort((a, b) => a.order_index - b.order_index)
          .map((row) => {
            const ex = Array.isArray(row.exercises) ? row.exercises[0] : row.exercises;
            return { name: ex?.name ?? '', sets: row.sets, repRange: row.rep_range };
          })
          .filter((e) => e.name),
      })),
    },
    locked: new Set(((trained.data ?? []) as Array<{ workout_id: string }>).map((r) => r.workout_id)),
  };
}

/** Change one of your saved splits. Only your copy changes. */
function EditSplit(): React.JSX.Element {
  const navigate = useNavigate();
  const { splitId = '' } = useParams();
  const catalog = useExerciseCatalog();
  const [loaded, setLoaded] = useState<Loaded | null | 'missing'>(null);
  const [draft, setDraft] = useState<SplitDraft | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void loadSplit(splitId).then((result) => {
      if (cancelled) return;
      if (!result) {
        setLoaded('missing');
        return;
      }
      setLoaded(result);
      setDraft(result.draft);
    });
    return () => {
      cancelled = true;
    };
  }, [splitId]);

  async function save(): Promise<void> {
    if (!draft || saving) return;
    const cleaned = sanitizeSplitDraft(draft);
    if ('error' in cleaned) {
      setError(cleaned.error);
      return;
    }
    setError(null);
    setSaving(true);
    const result = await postCoachJson<{ splitName: string }>('/api/updateSplit', { splitId, draft: cleaned.draft });
    setSaving(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    invalidateDashboardCache();
    invalidateExerciseCatalog();
    navigate('/lift', { replace: true });
  }

  async function remove(): Promise<void> {
    if (saving) return;
    setSaving(true);
    setError(null);
    const { error: deleteError } = await supabase.from('splits').delete().eq('id', splitId);
    setSaving(false);
    if (deleteError) {
      setError("Couldn't delete this split. If any of its days have been trained, it has to stay.");
      setConfirmDelete(false);
      return;
    }
    invalidateDashboardCache();
    navigate('/lift', { replace: true });
  }

  const canDelete = loaded !== null && loaded !== 'missing' && loaded.locked.size === 0;

  return (
    <ChatScreen>
      <header className="ob-header">
        <div className="ob-header-lead">
          <button type="button" className="ob-header-back" onClick={() => navigate(-1)} aria-label="Back">
            <IconChevronLeft />
          </button>
          <span className="ob-header-title">Edit split</span>
        </div>
      </header>

      <div className="ob-thread">
        {loaded === null && <p className="ob-coach ob-coach--note">Loading…</p>}
        {loaded === 'missing' && <p className="ob-coach ob-coach--note">That split isn't here any more.</p>}
        {loaded !== null && loaded !== 'missing' && draft && (
          <>
            <p className="ob-coach ob-coach--note">
              Changes apply to your copy only. A workout you have open picks them up when you reopen it.
            </p>
            <SplitEditor draft={draft} onChange={setDraft} catalog={catalog} lockedDayIds={loaded.locked} kicker="Editing">
              {error && <p className="ob-error">{error}</p>}
              <button type="button" className="ob-primary" onClick={() => void save()} disabled={saving}>
                {saving ? 'Saving…' : 'Save changes'}
              </button>
            </SplitEditor>

            {canDelete && (
              <div className="ob-danger-zone">
                {confirmDelete ? (
                  <>
                    <p className="ob-card-sub">Delete "{draft.name}"? It has never been trained, so nothing else is affected.</p>
                    <div className="ob-danger-row">
                      <button type="button" className="ob-secondary" onClick={() => setConfirmDelete(false)} disabled={saving}>
                        Keep it
                      </button>
                      <button type="button" className="ob-danger" onClick={() => void remove()} disabled={saving}>
                        Delete split
                      </button>
                    </div>
                  </>
                ) : (
                  <button type="button" className="ob-danger-link" onClick={() => setConfirmDelete(true)}>
                    Delete this split
                  </button>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </ChatScreen>
  );
}

export default EditSplit;
