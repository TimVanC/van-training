import { MAX_DAYS, MAX_EXERCISES_PER_DAY, MAX_SETS, NEW_EXERCISE, newDay, type DraftDay, type DraftExercise, type SplitDraft } from '../../lib/splitDraft.js';
import type { ProgressionMethod } from '../../lib/progressionMethods.js';
import ExerciseNameInput from './ExerciseNameInput';
import ProgressionPicker from './ProgressionPicker';

const IconX = ({ size = 14 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden>
    <line x1="18" y1="6" x2="6" y2="18" />
    <line x1="6" y1="6" x2="18" y2="18" />
  </svg>
);

const IconUp = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <polyline points="6 15 12 9 18 15" />
  </svg>
);

const IconDown = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <polyline points="6 9 12 15 18 9" />
  </svg>
);

const IconLock = () => (
  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <rect x="4" y="11" width="16" height="10" rx="2" />
    <path d="M8 11V7a4 4 0 0 1 8 0v4" />
  </svg>
);

function move<T>(list: T[], from: number, to: number): T[] {
  if (to < 0 || to >= list.length) return list;
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

interface SplitEditorProps {
  draft: SplitDraft;
  onChange: (next: SplitDraft) => void;
  /** Active catalog names for the exercise search. */
  catalog: string[];
  /** Day ids with logged workouts: renameable and movable, but not removable. */
  lockedDayIds?: ReadonlySet<string>;
  /** Shown under the title. */
  subtitle?: string;
  /** Headline label; "Your split" by default. */
  kicker?: string;
  /** Hide the progression picker (it is shown by default). */
  hideProgression?: boolean;
  /** Save button, errors and the like; rendered at the bottom of the card. */
  children?: React.ReactNode;
}

/**
 * The one editor for a split, wherever it appears: under the coach's reply,
 * in the manual builder, or when changing a saved split. Name, days in
 * order, each day's exercises with sets × reps, and the progression method.
 */
function SplitEditor({ draft, onChange, catalog, lockedDayIds, subtitle, kicker, hideProgression, children }: SplitEditorProps): React.JSX.Element {
  const setDay = (dayIndex: number, patch: Partial<DraftDay>) =>
    onChange({ ...draft, days: draft.days.map((d, i) => (i === dayIndex ? { ...d, ...patch } : d)) });
  const setExercise = (dayIndex: number, exIndex: number, patch: Partial<DraftExercise>) =>
    setDay(dayIndex, {
      exercises: draft.days[dayIndex].exercises.map((e, i) => (i === exIndex ? { ...e, ...patch } : e)),
    });

  const exerciseCount = draft.days.reduce((n, d) => n + d.exercises.length, 0);
  const method: ProgressionMethod = draft.progressionMethod ?? 'van';

  return (
    <section className="ob-card" aria-label="Your split">
      <p className="ob-card-kicker">{kicker ?? 'Your split'}</p>
      <input
        className="ob-input ob-input--title"
        value={draft.name}
        onChange={(e) => onChange({ ...draft, name: e.target.value })}
        aria-label="Split name"
        placeholder="Name your split"
        maxLength={60}
      />
      <p className="ob-card-sub">
        {subtitle ?? `${draft.days.length} ${draft.days.length === 1 ? 'day' : 'days'} · ${exerciseCount} ${exerciseCount === 1 ? 'exercise' : 'exercises'}.`}
      </p>

      {draft.days.map((day, dayIndex) => {
        const locked = Boolean(day.id && lockedDayIds?.has(day.id));
        return (
          <div key={day.id ?? `new-${dayIndex}`} className="ob-day">
            <div className="ob-day-head">
              <span className="ob-day-number">{dayIndex + 1}</span>
              <input
                className="ob-input ob-input--day"
                value={day.name}
                onChange={(e) => setDay(dayIndex, { name: e.target.value })}
                aria-label={`Day ${dayIndex + 1} name`}
                placeholder={`Day ${dayIndex + 1}`}
                maxLength={40}
              />
              <span className="ob-move">
                <button
                  type="button"
                  className="ob-move-btn"
                  onClick={() => onChange({ ...draft, days: move(draft.days, dayIndex, dayIndex - 1) })}
                  disabled={dayIndex === 0}
                  aria-label={`Move ${day.name || `day ${dayIndex + 1}`} up`}
                >
                  <IconUp />
                </button>
                <button
                  type="button"
                  className="ob-move-btn"
                  onClick={() => onChange({ ...draft, days: move(draft.days, dayIndex, dayIndex + 1) })}
                  disabled={dayIndex === draft.days.length - 1}
                  aria-label={`Move ${day.name || `day ${dayIndex + 1}`} down`}
                >
                  <IconDown />
                </button>
              </span>
              {locked ? (
                <span className="ob-locked" title="This day has logged workouts, so it stays in the split. Rename it or move it instead.">
                  <IconLock />
                </span>
              ) : (
                draft.days.length > 1 && (
                  <button
                    type="button"
                    className="ob-icon-btn"
                    onClick={() => onChange({ ...draft, days: draft.days.filter((_, i) => i !== dayIndex) })}
                    aria-label={`Remove ${day.name || `day ${dayIndex + 1}`}`}
                  >
                    <IconX />
                  </button>
                )
              )}
            </div>
            {locked && <p className="ob-locked-note">Trained before, so this day stays. You can rename it or change its exercises.</p>}

            {day.exercises.map((ex, exIndex) => (
              <div key={exIndex} className="ob-exercise">
                <div className="ob-exercise-main">
                  <ExerciseNameInput
                    value={ex.name}
                    onChange={(name) => setExercise(dayIndex, exIndex, { name })}
                    catalog={catalog}
                    aria-label="Exercise name"
                  />
                  <span className="ob-move">
                    <button
                      type="button"
                      className="ob-move-btn"
                      onClick={() => setDay(dayIndex, { exercises: move(day.exercises, exIndex, exIndex - 1) })}
                      disabled={exIndex === 0}
                      aria-label={`Move ${ex.name || 'exercise'} up`}
                    >
                      <IconUp />
                    </button>
                    <button
                      type="button"
                      className="ob-move-btn"
                      onClick={() => setDay(dayIndex, { exercises: move(day.exercises, exIndex, exIndex + 1) })}
                      disabled={exIndex === day.exercises.length - 1}
                      aria-label={`Move ${ex.name || 'exercise'} down`}
                    >
                      <IconDown />
                    </button>
                  </span>
                  <button
                    type="button"
                    className="ob-icon-btn"
                    onClick={() => setDay(dayIndex, { exercises: day.exercises.filter((_, i) => i !== exIndex) })}
                    aria-label={`Remove ${ex.name || 'exercise'}`}
                  >
                    <IconX />
                  </button>
                </div>
                <div className="ob-exercise-dose">
                  <input
                    className="ob-input ob-input--num"
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={MAX_SETS}
                    value={ex.sets}
                    onChange={(e) => setExercise(dayIndex, exIndex, { sets: Number(e.target.value) })}
                    aria-label="Sets"
                  />
                  <span className="ob-dose-word">sets ×</span>
                  <input
                    className="ob-input ob-input--reps"
                    value={ex.repRange}
                    onChange={(e) => setExercise(dayIndex, exIndex, { repRange: e.target.value })}
                    aria-label="Rep range"
                    placeholder="8-12"
                    maxLength={12}
                  />
                  <span className="ob-dose-word">reps</span>
                </div>
              </div>
            ))}

            {day.exercises.length < MAX_EXERCISES_PER_DAY && (
              <button
                type="button"
                className="ob-add"
                onClick={() => setDay(dayIndex, { exercises: [...day.exercises, { ...NEW_EXERCISE }] })}
              >
                + Add exercise
              </button>
            )}
          </div>
        );
      })}

      {draft.days.length < MAX_DAYS && (
        <button
          type="button"
          className="ob-add ob-add--day"
          onClick={() => onChange({ ...draft, days: [...draft.days, newDay(draft.days.length + 1)] })}
        >
          + Add day
        </button>
      )}

      {!hideProgression && (
        <ProgressionPicker value={method} onChange={(next) => onChange({ ...draft, progressionMethod: next })} />
      )}

      {children}
    </section>
  );
}

export default SplitEditor;
