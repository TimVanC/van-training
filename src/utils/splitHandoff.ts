import type { SplitDraft } from '../lib/splitDraft.js';

const KEY = 'van_training_split_handoff';

/**
 * Carries a half-built split from the manual builder into the Coach Van
 * chat (and back), so "Ask Coach Van" continues from what the lifter has
 * typed instead of starting over. Lives for the tab only.
 */
export function setHandoffDraft(draft: SplitDraft): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(draft));
  } catch {
    // Storage full or blocked: the coach simply starts fresh.
  }
}

export function takeHandoffDraft(): SplitDraft | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    sessionStorage.removeItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SplitDraft;
    return parsed && Array.isArray(parsed.days) ? parsed : null;
  } catch {
    return null;
  }
}
