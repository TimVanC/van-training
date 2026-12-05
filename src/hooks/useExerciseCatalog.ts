import { useEffect, useState } from 'react';
import { supabase } from '../utils/supabaseClient';

let cached: string[] | null = null;
let pending: Promise<string[]> | null = null;

async function fetchCatalog(): Promise<string[]> {
  const { data } = await supabase.from('exercises').select('name').eq('is_archived', false).order('name');
  const names = ((data ?? []) as Array<{ name: string }>).map((r) => r.name).filter((n) => typeof n === 'string' && n.trim());
  cached = names;
  return names;
}

/** Forget the cached list so the next screen sees names added since. */
export function invalidateExerciseCatalog(): void {
  cached = null;
  pending = null;
}

/** Every active exercise name in the shared catalog, for search and matching. */
export function useExerciseCatalog(): string[] {
  const [names, setNames] = useState<string[]>(cached ?? []);

  useEffect(() => {
    if (cached) return;
    let cancelled = false;
    pending ??= fetchCatalog().finally(() => {
      pending = null;
    });
    void pending.then((list) => {
      if (!cancelled) setNames(list);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  return names;
}
