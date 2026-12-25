import { useState } from 'react';
import ChatScreen from '../components/coach/ChatScreen';
import { useLocation, useNavigate } from 'react-router-dom';
import SplitEditor from '../components/split/SplitEditor';
import { useCoachEnabled } from '../hooks/useCoachEnabled';
import { invalidateDashboardCache } from '../hooks/useDashboardData';
import { invalidateExerciseCatalog, useExerciseCatalog } from '../hooks/useExerciseCatalog';
import { pathAfterSplit, withNext } from '../lib/connectedApps';
import { emptyDraft, sanitizeSplitDraft, type SplitDraft } from '../lib/splitDraft.js';
import { postCoachJson } from '../utils/coachApi';
import { setHandoffDraft } from '../utils/splitHandoff';

function IconChevronLeft(): React.JSX.Element {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <polyline points="15 18 9 12 15 6" />
    </svg>
  );
}

/** Build a split by hand: name it, add days and exercises, pick how it progresses, save. */
function ManualSplit(): React.JSX.Element {
  const navigate = useNavigate();
  const { search } = useLocation();
  const coachEnabled = useCoachEnabled();
  const catalog = useExerciseCatalog();
  const [draft, setDraft] = useState<SplitDraft>(() => emptyDraft());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(): Promise<void> {
    if (saving) return;
    const cleaned = sanitizeSplitDraft(draft);
    if ('error' in cleaned) {
      setError(cleaned.error);
      return;
    }
    setError(null);
    setSaving(true);
    const result = await postCoachJson<{ splitId: string }>('/api/saveSplit', { draft: cleaned.draft });
    setSaving(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    invalidateDashboardCache();
    invalidateExerciseCatalog();
    navigate(pathAfterSplit(search, result.data.splitId, '/lift'), { replace: true });
  }

  function askCoach(): void {
    setHandoffDraft(draft);
    navigate(withNext('/onboarding?mode=coach', search));
  }

  return (
    <ChatScreen>
      <header className="ob-header">
        <div className="ob-header-lead">
          <button type="button" className="ob-header-back" onClick={() => navigate(-1)} aria-label="Back">
            <IconChevronLeft />
          </button>
          <span className="ob-header-title">New split</span>
        </div>
        {coachEnabled && (
          <button type="button" className="ob-header-skip" onClick={askCoach}>
            Ask Coach Van
          </button>
        )}
      </header>

      <div className="ob-thread">
        <p className="ob-coach ob-coach--note">
          Name it, add your days in the order you run them, and search for each exercise. Picking a name from the list
          keeps its history lined up with your other splits; anything new is added to the catalog.
        </p>
        <SplitEditor draft={draft} onChange={setDraft} catalog={catalog}>
          {error && <p className="ob-error">{error}</p>}
          <button type="button" className="ob-primary" onClick={() => void save()} disabled={saving}>
            {saving ? 'Saving…' : 'Save split'}
          </button>
          {coachEnabled && (
            <button type="button" className="ob-secondary" onClick={askCoach}>
              Hand this to Coach Van
            </button>
          )}
        </SplitEditor>
      </div>
    </ChatScreen>
  );
}

export default ManualSplit;
