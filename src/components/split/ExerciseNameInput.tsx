import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { matchExercises } from '../../lib/exerciseSearch.js';

interface ExerciseNameInputProps {
  value: string;
  onChange: (next: string) => void;
  catalog: string[];
  placeholder?: string;
  'aria-label'?: string;
  className?: string;
}

/**
 * Exercise name field with a search over the shared catalog. Picking a
 * catalog name keeps history lined up across splits; anything else becomes
 * a new exercise, which the field says plainly.
 */
function ExerciseNameInput({ value, onChange, catalog, placeholder, className, ...rest }: ExerciseNameInputProps): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const listId = useId();

  const suggestions = useMemo(() => matchExercises(catalog, value), [catalog, value]);
  const exact = useMemo(() => catalog.some((n) => n.toLowerCase() === value.trim().toLowerCase()), [catalog, value]);
  const showList = open && suggestions.length > 0 && !(suggestions.length === 1 && exact);
  const isNew = value.trim().length > 1 && !exact && catalog.length > 0;

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [open]);

  function pick(name: string): void {
    onChange(name);
    setOpen(false);
    setActive(-1);
  }

  return (
    <div ref={wrapRef} className={`exname${className ? ` ${className}` : ''}`}>
      <input
        className="ob-input ob-input--exercise"
        value={value}
        placeholder={placeholder ?? 'Exercise'}
        maxLength={80}
        autoComplete="off"
        autoCapitalize="words"
        role="combobox"
        aria-expanded={showList}
        aria-controls={listId}
        aria-autocomplete="list"
        onChange={(e) => {
          onChange(e.target.value);
          setOpen(true);
          setActive(-1);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (!showList) return;
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setActive((a) => Math.min(a + 1, suggestions.length - 1));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActive((a) => Math.max(a - 1, -1));
          } else if (e.key === 'Enter' && active >= 0) {
            e.preventDefault();
            pick(suggestions[active]);
          } else if (e.key === 'Escape') {
            setOpen(false);
          }
        }}
        {...rest}
      />
      {isNew && !showList && <span className="exname-new">New</span>}
      {showList && (
        <ul id={listId} className="exname-list" role="listbox">
          {suggestions.map((name, i) => (
            <li
              key={name}
              role="option"
              aria-selected={i === active}
              className={`exname-item${i === active ? ' exname-item--active' : ''}`}
              onPointerDown={(e) => {
                // Pointer-down, not click: the input would blur first and close the list.
                e.preventDefault();
                pick(name);
              }}
            >
              {name}
            </li>
          ))}
          {isNew && (
            <li className="exname-item exname-item--note" aria-disabled>
              Or keep "{value.trim()}" as a new exercise
            </li>
          )}
        </ul>
      )}
    </div>
  );
}

export default ExerciseNameInput;
