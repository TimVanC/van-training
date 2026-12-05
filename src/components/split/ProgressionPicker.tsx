import { PROGRESSION_METHOD_INFO, PROGRESSION_METHODS, type ProgressionMethod } from '../../lib/progressionMethods.js';

interface ProgressionPickerProps {
  value: ProgressionMethod;
  onChange: (next: ProgressionMethod) => void;
}

/**
 * How this split should progress. One option open at a time with its full
 * description; the rest show a one-line summary. The app's own method is
 * first and preselected.
 */
function ProgressionPicker({ value, onChange }: ProgressionPickerProps): React.JSX.Element {
  return (
    <fieldset className="prog-picker">
      <legend className="ob-card-kicker">Progressive overload</legend>
      <p className="ob-card-sub">How should the weights move on this split? Pick one; you can change it any time.</p>
      <div className="prog-options" role="radiogroup" aria-label="Progression method">
        {PROGRESSION_METHODS.map((id) => {
          const info = PROGRESSION_METHOD_INFO[id];
          const selected = id === value;
          return (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={selected}
              className={`prog-option${selected ? ' prog-option--selected' : ''}`}
              onClick={() => onChange(id)}
            >
              <span className="prog-option-head">
                <span className="prog-option-dot" aria-hidden />
                <span className="prog-option-name">{info.name}</span>
                {id === 'van' && <span className="prog-option-badge">Default</span>}
              </span>
              <span className="prog-option-summary">{info.summary}</span>
              {selected && <span className="prog-option-detail">{info.detail}</span>}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

export default ProgressionPicker;
