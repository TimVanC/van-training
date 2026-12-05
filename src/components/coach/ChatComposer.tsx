import { useEffect, useRef, useState } from 'react';
import { useDictation } from '../../hooks/useDictation';

const IconPlus = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden>
    <line x1="12" y1="5" x2="12" y2="19" />
    <line x1="5" y1="12" x2="19" y2="12" />
  </svg>
);

const IconArrowUp = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <line x1="12" y1="19" x2="12" y2="5" />
    <polyline points="5 12 12 5 19 12" />
  </svg>
);

const IconMic = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <rect x="9" y="3" width="6" height="12" rx="3" />
    <path d="M5 11a7 7 0 0 0 14 0" />
    <line x1="12" y1="18" x2="12" y2="21" />
  </svg>
);

const IconCheck = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <polyline points="5 12.5 10 17.5 19 7" />
  </svg>
);

const IconX = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden>
    <line x1="18" y1="6" x2="6" y2="18" />
    <line x1="6" y1="6" x2="18" y2="18" />
  </svg>
);

const WAVE_BARS = 22;
const WAVE_PULSE_MS = 180;

/** Simulated waveform shown while dictation is live; amplitude is not metered. */
function DictationWave(): React.JSX.Element {
  const [heights, setHeights] = useState<number[]>(() => Array.from({ length: WAVE_BARS }, () => 0.3));
  useEffect(() => {
    const id = window.setInterval(() => {
      setHeights(Array.from({ length: WAVE_BARS }, () => 0.15 + Math.random() * 0.85));
    }, WAVE_PULSE_MS);
    return () => window.clearInterval(id);
  }, []);
  return (
    <div className="ob-wave" aria-hidden>
      {heights.map((h, i) => (
        <span key={i} className="ob-wave-bar" style={{ transform: `scaleY(${h})` }} />
      ))}
    </div>
  );
}

/** Round control with a press pulse (scale dip and spring back) that reads even on quick taps. */
function PulseButton({
  className,
  onClick,
  disabled,
  label,
  children,
}: {
  className?: string;
  onClick: () => void;
  disabled?: boolean;
  label: string;
  children: React.ReactNode;
}): React.JSX.Element {
  const [pulsing, setPulsing] = useState(false);
  return (
    <button
      type="button"
      className={`ob-round${pulsing ? ' ob-round--pulse' : ''}${className ? ` ${className}` : ''}`}
      onClick={() => {
        setPulsing(true);
        onClick();
      }}
      onAnimationEnd={() => setPulsing(false)}
      disabled={disabled}
      aria-label={label}
    >
      {children}
    </button>
  );
}

interface ChatComposerProps {
  value: string;
  onChange: (value: string) => void;
  onSend: () => void;
  canSend: boolean;
  placeholder: string;
  hint?: string;
  error?: string | null;
  /** Shows the + button when provided. */
  onAttach?: () => void;
  attachDisabled?: boolean;
  /** True while a reply is on its way; the controls wait. */
  busy?: boolean;
  /** Pending attachments, rendered inside the card above the text. */
  children?: React.ReactNode;
}

/**
 * The rounded message box at the bottom of a coach conversation. Text on
 * top, controls below: attach on the left, mic and send on the right; send
 * springs in once there is something to send. While dictating, the control
 * row becomes cancel · waveform · accept and the live transcript streams
 * above the card, with the conversation dimmed behind it.
 */
function ChatComposer({
  value,
  onChange,
  onSend,
  canSend,
  placeholder,
  hint,
  error,
  onAttach,
  attachDisabled,
  busy,
  children,
}: ChatComposerProps): React.JSX.Element {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const dictation = useDictation((heard) => {
    const current = value.trim();
    onChange(current ? `${current} ${heard}` : heard);
    // Back to the keyboard, with the cursor at the end of the dictated text.
    window.setTimeout(() => textareaRef.current?.focus(), 0);
  });
  const listening = dictation.phase === 'listening';

  // Grow with the content, up to the CSS max-height.
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [value, listening]);

  const shownError = error ?? dictation.error;

  return (
    <>
      {listening && <div className="ob-dim" aria-hidden />}
      <div className="ob-composer-wrap">
        {listening && dictation.transcript && <p className="ob-live-transcript">{dictation.transcript}</p>}
        {shownError && !listening && <p className="ob-error">{shownError}</p>}
        <div className={`ob-composer${listening ? ' ob-composer--listening' : ''}`}>
          {children}
          {/* Hidden, not unmounted, while dictating: unmounting the focused field dismisses the keyboard. */}
          <div className={listening ? 'ob-textarea-hide' : undefined} aria-hidden={listening}>
            <textarea
              ref={textareaRef}
              className="ob-textarea"
              rows={1}
              placeholder={placeholder}
              value={value}
              onChange={(e) => onChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  if (canSend) onSend();
                }
              }}
              maxLength={4000}
              disabled={busy}
              tabIndex={listening ? -1 : undefined}
            />
          </div>

          {listening ? (
            <div className="ob-composer-row ob-composer-row--dictating">
              <button type="button" className="ob-round" onClick={dictation.cancel} aria-label="Cancel dictation">
                <IconX />
              </button>
              <DictationWave />
              <button type="button" className="ob-round ob-round--send" onClick={dictation.accept} aria-label="Use dictated text">
                <IconCheck />
              </button>
            </div>
          ) : (
            <div className="ob-composer-row">
              {onAttach && (
                <PulseButton onClick={onAttach} disabled={attachDisabled || busy} label="Attach a file">
                  <IconPlus />
                </PulseButton>
              )}
              <span className="ob-composer-hint">{hint}</span>
              {dictation.supported && (
                <PulseButton
                  onClick={dictation.start}
                  disabled={busy || dictation.phase === 'preparing'}
                  label="Dictate a message"
                  className={dictation.phase === 'preparing' ? 'ob-round--preparing' : undefined}
                >
                  {dictation.phase === 'preparing' ? <span className="ob-spinner" aria-hidden /> : <IconMic />}
                </PulseButton>
              )}
              {canSend && (
                <button type="button" className="ob-round ob-round--send ob-round--enter" onClick={onSend} aria-label="Send">
                  <IconArrowUp />
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </>
  );
}

export default ChatComposer;
