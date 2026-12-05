import { useEffect, useState } from 'react';
import type { DecayReport } from '../lib/decay.js';
import { supabase } from '../utils/supabaseClient';

const CACHE_MS = 60_000;
let cache: { data: DecayReport; fetchedAt: number } | null = null;
let pending: Promise<DecayReport | null> | null = null;

async function fetchDecay(): Promise<DecayReport | null> {
  try {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    const response = await fetch('/api/getDecay', { cache: 'no-store', headers: token ? { Authorization: `Bearer ${token}` } : {} });
    if (!response.ok) return null;
    const report = (await response.json()) as DecayReport;
    cache = { data: report, fetchedAt: Date.now() };
    return report;
  } catch {
    return null;
  }
}

export function invalidateDecayCache(): void {
  cache = null;
}

/** The muscle-decay report, cached for a minute so Home and Muscle Lab share one fetch. */
export function useDecay(): { data: DecayReport | null; loading: boolean } {
  const fresh = cache && Date.now() - cache.fetchedAt < CACHE_MS ? cache.data : null;
  const [data, setData] = useState<DecayReport | null>(fresh);
  const [loading, setLoading] = useState(fresh === null);

  useEffect(() => {
    if (fresh) return;
    let cancelled = false;
    pending ??= fetchDecay().finally(() => {
      pending = null;
    });
    void pending.then((report) => {
      if (cancelled) return;
      setData(report);
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [fresh]);

  return { data, loading };
}
