import { useNavigate } from 'react-router-dom';

export interface ConnectSplit {
  id: string;
  name: string;
  /** "Push / Pull / Legs", from the split's own day names. */
  summary: string;
}

interface ConnectSplitPickerProps {
  splits: ConnectSplit[];
  selected: string | null;
  onSelect: (splitId: string) => void;
  /** Where the split builder comes back to. */
  returnTo: string;
  disabled: boolean;
}

/** Which split are you running now? Without one, the way to make it, right here. */
function ConnectSplitPicker({ splits, selected, onSelect, returnTo, disabled }: ConnectSplitPickerProps): React.JSX.Element {
  const navigate = useNavigate();
  const create = (): void => {
    void navigate(`/splits/new?next=${encodeURIComponent(returnTo)}`);
  };

  if (splits.length === 0) {
    return (
      <>
        <h2>First, your split</h2>
        <p className="settings-note">
          You don&rsquo;t have a split yet. Scan yours in, build one with Coach Van, or write it yourself. You come back here when it&rsquo;s saved.
        </p>
        <button type="button" className="auth-submit-button" onClick={create} disabled={disabled}>
          Create your split
        </button>
      </>
    );
  }

  return (
    <>
      <h2 id="connect-split-title">Which split are you running now?</h2>
      <fieldset className="connect-splits" aria-labelledby="connect-split-title" disabled={disabled}>
        {splits.map((split) => (
          <label key={split.id} className="connect-split">
            <input type="radio" name="split" checked={split.id === selected} onChange={() => onSelect(split.id)} />
            <span>
              {split.name}
              <small>{split.summary}</small>
            </span>
          </label>
        ))}
      </fieldset>
      <button type="button" className="settings-btn connect-app-second" onClick={create} disabled={disabled}>
        Create a new split
      </button>
    </>
  );
}

export default ConnectSplitPicker;
