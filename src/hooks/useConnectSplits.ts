import { useEffect, useState } from 'react';
import type { ConnectSplit } from '../components/ConnectSplitPicker';
import { isImportSplit } from '../lib/connectedApps';
import { describeSplitDays, pickActiveSplit } from '../lib/rotation.js';
import { supabase } from '../utils/supabaseClient';

interface SplitRow {
  id: string;
  name: string;
  is_preferred: boolean | null;
  workouts: Array<{ name: string; order_index: number }> | null;
}

interface ConnectSplits {
  splits: ConnectSplit[];
  /** The one they most likely run now: their default, else the one trained last. */
  current: string | null;
}

async function load(userId: string): Promise<ConnectSplits> {
  const [splits, last] = await Promise.all([
    supabase
      .from('splits')
      .select('id, name, is_preferred, workouts(name, order_index)')
      .eq('user_id', userId)
      .order('created_at', { ascending: true }),
    supabase
      .from('sessions')
      .select('workouts(splits(name))')
      .eq('user_id', userId)
      .order('date', { ascending: false })
      .limit(1),
  ]);
  if (splits.error) throw splits.error;
  // One without days says nothing about a training week.
  const rows = (splits.data as SplitRow[]).filter((row) => !isImportSplit(row.name) && (row.workouts ?? []).length > 0);
  const lastRows = (last.data ?? []) as unknown as Array<{ workouts: { splits: { name: string } | null } | null }>;
  const current = pickActiveSplit(
    rows.map((row) => ({ id: row.id, name: row.name, isPreferred: row.is_preferred === true })),
    lastRows.map((row) => ({ splitName: row.workouts?.splits?.name ?? '' })),
  );
  return {
    splits: rows.map((row) => {
      const days = [...(row.workouts ?? [])].sort((a, b) => a.order_index - b.order_index).map((day) => day.name);
      const short = describeSplitDays(days);
      // "Day 1", "Day 2" would shorten to just "Day".
      return { id: row.id, name: row.name, summary: short.includes(' / ') ? short : days.join(' / ') };
    }),
    current: current?.id ?? null,
  };
}

/** The splits to choose from while linking another app. Null while loading. */
export function useConnectSplits(userId: string | null): { data: ConnectSplits | null; failed: boolean } {
  const [data, setData] = useState<ConnectSplits | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    load(userId)
      .then((loaded) => {
        if (!cancelled) setData(loaded);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [userId]);

  return { data, failed };
}
