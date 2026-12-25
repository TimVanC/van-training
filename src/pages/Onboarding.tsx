import { useEffect, useRef, useState } from 'react';
import ChatScreen from '../components/coach/ChatScreen';
import { useNavigate, useSearchParams } from 'react-router-dom';
import ChatComposer from '../components/coach/ChatComposer';
import SplitEditor from '../components/split/SplitEditor';
import { invalidateDashboardCache } from '../hooks/useDashboardData';
import { invalidateExerciseCatalog, useExerciseCatalog } from '../hooks/useExerciseCatalog';
import { nextPath, pathAfterSplit } from '../lib/connectedApps';
import type { SplitDraft } from '../lib/splitDraft.js';
import type { ChatAttachment, ChatTurn, OnboardingChatResponse } from '../types/onboarding';
import { ATTACHMENT_ACCEPT, AttachmentError, fileToAttachment } from '../utils/attachments';
import { postCoachJson } from '../utils/coachApi';
import { takeHandoffDraft } from '../utils/splitHandoff';

/** Which door the lifter came through; it only changes the opening line and the save destination. */
type Mode = 'onboarding' | 'scan' | 'coach' | 'handoff';

const GREETINGS: Record<Mode, string> = {
  onboarding:
    "Hey, I'm Coach Van. Show me what you're running right now: a screenshot of your notes, a spreadsheet, a PDF, or just type it out, and I'll set it up for you. No program yet? Tell me your goal and how many days a week you can train, and I'll build one around you.",
  scan:
    "Show me the workout and I'll set it up exactly as you run it. A photo of your notebook, a screenshot of your notes app, a PDF or spreadsheet all work, or tap the mic and just say it.",
  coach:
    "Let's build you a split. Tell me your goal, how many days a week you can train, what equipment you've got and how long you've been lifting, and I'll put one together. Or describe a program you already like and I'll set that up.",
  handoff:
    "Here's the split you've started. Tell me what to change, or ask me to fill in the rest around it.",
};

/** Four intake topics plus the split to review; the server reports the same total. */
const INITIAL_PROGRESS = { current: 0, total: 5 };

const MAX_ATTACHMENTS = 4;
/** Vercel rejects request bodies over ~4.5 MB; stay clear of it. */
const MAX_REQUEST_CHARS = 4_000_000;

const IconX = ({ size = 14 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden>
    <line x1="18" y1="6" x2="6" y2="18" />
    <line x1="6" y1="6" x2="18" y2="18" />
  </svg>
);

function AttachmentChip({ attachment, onRemove }: { attachment: ChatAttachment; onRemove?: () => void }): React.JSX.Element {
  return (
    <span className="ob-chip">
      {attachment.kind === 'image' ? (
        <img className="ob-chip-thumb" src={`data:${attachment.mediaType};base64,${attachment.data}`} alt="" />
      ) : (
        <span className="ob-chip-kind">{attachment.kind === 'pdf' ? 'PDF' : 'FILE'}</span>
      )}
      <span className="ob-chip-name">{attachment.name}</span>
      {onRemove && (
        <button type="button" className="ob-chip-remove" onClick={onRemove} aria-label={`Remove ${attachment.name}`}>
          <IconX size={12} />
        </button>
      )}
    </span>
  );
}

function Onboarding({ onDone }: { onDone: (saved: boolean) => void }): React.JSX.Element {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [handoff] = useState(() => takeHandoffDraft());
  const requested = params.get('mode');
  const mode: Mode = handoff ? 'handoff' : requested === 'scan' || requested === 'coach' ? requested : 'onboarding';
  // Existing users come through the hub; they go back to their splits, not the home redirect.
  const fromHub = mode !== 'onboarding';
  const home = fromHub ? '/lift' : '/';
  const catalog = useExerciseCatalog();
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [draft, setDraft] = useState<SplitDraft | null>(handoff);
  const [text, setText] = useState('');
  const [progress, setProgress] = useState(handoff ? { current: 5, total: 5 } : INITIAL_PROGRESS);
  const [pending, setPending] = useState<ChatAttachment[]>([]);
  const [sending, setSending] = useState(false);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);

  // Keep the newest message (or the typing dots) in view.
  const hasDraft = draft !== null;
  useEffect(() => {
    // A fresh draft is read from its top; everything else follows the newest message.
    if (hasDraft && !sending && cardRef.current) {
      cardRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } else {
      endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [turns.length, sending, hasDraft]);

  async function handleFiles(files: FileList | null): Promise<void> {
    if (!files || files.length === 0) return;
    setError(null);
    setReading(true);
    const added: ChatAttachment[] = [];
    for (const file of Array.from(files)) {
      if (pending.length + added.length >= MAX_ATTACHMENTS) {
        setError(`Up to ${MAX_ATTACHMENTS} files per message.`);
        break;
      }
      try {
        added.push(await fileToAttachment(file));
      } catch (e) {
        setError(e instanceof AttachmentError ? e.message : `Couldn't read ${file.name}.`);
      }
    }
    setPending((current) => [...current, ...added]);
    setReading(false);
    if (fileInputRef.current) fileInputRef.current.value = '';
    if (cameraInputRef.current) cameraInputRef.current.value = '';
  }

  async function send(): Promise<void> {
    const content = text.trim();
    if (sending || (content.length === 0 && pending.length === 0)) return;

    const turn: ChatTurn = { role: 'user', content, ...(pending.length > 0 ? { attachments: pending } : {}) };
    const nextTurns = [...turns, turn];
    const body = { messages: nextTurns, draft };
    if (JSON.stringify(body).length > MAX_REQUEST_CHARS) {
      setError('Those files are too large together. Send fewer at a time.');
      return;
    }

    setError(null);
    setTurns(nextTurns);
    setText('');
    setPending([]);
    setSending(true);
    const result = await postCoachJson<OnboardingChatResponse>('/api/onboardingChat', body);
    setSending(false);
    if (!result.ok) {
      // Put the message back so nothing the user typed or attached is lost.
      setTurns(turns);
      setText(content);
      setPending(turn.attachments ?? []);
      setError(result.error);
      return;
    }
    setTurns([...nextTurns, { role: 'assistant', content: result.data.reply }]);
    // The counter only moves forward, even if a later reply reports less.
    if (result.data.progress) {
      const next = result.data.progress;
      setProgress((current) => ({ total: next.total, current: Math.max(current.current, Math.min(next.current, next.total)) }));
    }
    if (result.data.split) {
      setDraft(result.data.split);
      setSaveError(null);
    }
  }

  async function save(): Promise<void> {
    if (!draft || saving) return;
    setSaveError(null);
    setSaving(true);
    const result = await postCoachJson<{ splitId: string }>('/api/saveSplit', { draft });
    if (!result.ok) {
      setSaving(false);
      setSaveError(result.error);
      return;
    }
    invalidateDashboardCache();
    invalidateExerciseCatalog();
    onDone(true);
    navigate(pathAfterSplit(`?${params.toString()}`, result.data.splitId, home), { replace: true });
  }

  function leave(): void {
    onDone(false);
    navigate(nextPath(`?${params.toString()}`, home), { replace: true });
  }

  const canSend = !sending && !reading && (text.trim().length > 0 || pending.length > 0);

  return (
    <ChatScreen>
      <header className="ob-header">
        <span className="ob-header-title">Coach Van</span>
        <button type="button" className="ob-header-skip" onClick={leave}>
          {draft ? 'Close' : fromHub ? 'Cancel' : 'Skip for now'}
        </button>
      </header>
      <div
        className="ob-progress"
        role="progressbar"
        aria-label="Setup progress"
        aria-valuemin={0}
        aria-valuemax={progress.total}
        aria-valuenow={progress.current}
      >
        <div className="ob-progress-track">
          <div className="ob-progress-fill" style={{ width: `${(progress.current / progress.total) * 100}%` }} />
        </div>
        <span className="ob-progress-count">
          {progress.current} / {progress.total}
        </span>
      </div>

      <div className="ob-thread">
        <p className="ob-coach">{GREETINGS[mode]}</p>

        {mode === 'scan' && turns.length === 0 && !draft && (
          <div className="ob-scan-row">
            <button type="button" className="ob-scan-btn" onClick={() => cameraInputRef.current?.click()}>
              Take a photo
            </button>
            <button type="button" className="ob-scan-btn" onClick={() => fileInputRef.current?.click()}>
              Choose a file
            </button>
          </div>
        )}

        {turns.map((turn, i) =>
          turn.role === 'assistant' ? (
            <p key={i} className="ob-coach">
              {turn.content}
            </p>
          ) : (
            <div key={i} className="ob-user">
              {turn.attachments && turn.attachments.length > 0 && (
                <div className="ob-user-files">
                  {turn.attachments.map((a, j) => (
                    <AttachmentChip key={j} attachment={a} />
                  ))}
                </div>
              )}
              {turn.content && <p className="ob-bubble">{turn.content}</p>}
            </div>
          ),
        )}

        {sending && (
          <div className="ob-typing" role="status" aria-label="Coach Van is thinking">
            <span />
            <span />
            <span />
          </div>
        )}

        {draft && !sending && (
          <div ref={cardRef} className="ob-card-anchor">
            <SplitEditor
              draft={draft}
              onChange={setDraft}
              catalog={catalog}
              subtitle={`${draft.days.length} ${draft.days.length === 1 ? 'day' : 'days'} · ${draft.days.reduce((n, d) => n + d.exercises.length, 0)} exercises. Edit anything here, or tell Coach Van what to change.`}
            >
              {saveError && <p className="ob-error">{saveError}</p>}
              <button type="button" className="ob-primary" onClick={() => void save()} disabled={saving}>
                {saving ? 'Saving…' : fromHub ? 'Save this split' : 'Looks right, start training'}
              </button>
            </SplitEditor>
          </div>
        )}

        <div ref={endRef} />
      </div>

      <ChatComposer
        value={text}
        onChange={setText}
        onSend={() => void send()}
        canSend={canSend}
        placeholder={draft ? 'Ask for a change' : 'Message Coach Van'}
        hint={reading ? 'Reading file…' : 'Screenshot, PDF, spreadsheet or text'}
        error={error}
        onAttach={() => fileInputRef.current?.click()}
        attachDisabled={sending || reading}
        busy={sending}
      >
        {pending.length > 0 && (
          <div className="ob-pending">
            {pending.map((a, i) => (
              <AttachmentChip key={i} attachment={a} onRemove={() => setPending((c) => c.filter((_, j) => j !== i))} />
            ))}
          </div>
        )}
      </ChatComposer>
        <input
          ref={fileInputRef}
          type="file"
          accept={ATTACHMENT_ACCEPT}
          multiple
          hidden
          onChange={(e) => void handleFiles(e.target.files)}
        />
        <input
          ref={cameraInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          hidden
          onChange={(e) => void handleFiles(e.target.files)}
        />
    </ChatScreen>
  );
}

export default Onboarding;
