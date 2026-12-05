import type { SupabaseClient } from '@supabase/supabase-js';
import type { SplitDraft } from '../../src/lib/splitDraft.js';

interface ExerciseRow {
  id: string;
  name: string;
  is_archived: boolean | null;
}

export const exerciseKey = (name: string): string => name.trim().toLowerCase();

/**
 * Resolve every exercise name in a draft to a catalog row, creating rows for
 * names the catalog doesn't have. Exercises are shared by name across splits
 * so history lines up; an archived name is refused rather than revived.
 */
export async function resolveDraftExercises(
  supabase: SupabaseClient,
  draft: SplitDraft,
): Promise<{ byName: Map<string, ExerciseRow> } | { error: string }> {
  const { data: catalogRows, error: catalogError } = await supabase
    .from('exercises')
    .select('id, name, is_archived')
    .limit(5000);
  if (catalogError) throw catalogError;
  const byName = new Map<string, ExerciseRow>();
  for (const row of (catalogRows ?? []) as ExerciseRow[]) byName.set(exerciseKey(row.name), row);

  const wanted = new Map<string, string>();
  for (const day of draft.days) for (const ex of day.exercises) wanted.set(exerciseKey(ex.name), ex.name);
  const archived = [...wanted.keys()].filter((k) => byName.get(k)?.is_archived);
  if (archived.length > 0) {
    return { error: `"${byName.get(archived[0])!.name}" isn't available. Rename that exercise and save again.` };
  }
  const missing = [...wanted].filter(([k]) => !byName.has(k)).map(([, name]) => ({ name }));
  if (missing.length > 0) {
    const { data: inserted, error: insertError } = await supabase
      .from('exercises')
      .insert(missing)
      .select('id, name, is_archived');
    if (insertError) throw insertError;
    for (const row of (inserted ?? []) as ExerciseRow[]) byName.set(exerciseKey(row.name), row);
  }
  return { byName };
}
