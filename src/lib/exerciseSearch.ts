/** Search over the shared exercise catalog, for the split editor. Pure module. */

const MAX_SUGGESTIONS = 6;

/** Catalog names matching every word typed, exact-prefix matches first. */
export function matchExercises(catalog: string[], query: string, limit = MAX_SUGGESTIONS): string[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const words = q.split(/\s+/);
  const scored: Array<{ name: string; score: number }> = [];
  for (const name of catalog) {
    const n = name.toLowerCase();
    if (!words.every((w) => n.includes(w))) continue;
    const score = n === q ? 0 : n.startsWith(q) ? 1 : n.split(/\s+/).some((t) => t.startsWith(words[0])) ? 2 : 3;
    scored.push({ name, score });
  }
  scored.sort((a, b) => a.score - b.score || a.name.localeCompare(b.name));
  return scored.slice(0, limit).map((s) => s.name);
}
