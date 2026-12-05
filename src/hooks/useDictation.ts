import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Voice dictation through the browser's own speech recognition (Web Speech
 * API). Nothing leaves the device through our servers; Safari and Chrome do
 * the transcription themselves. Unsupported browsers report `supported:
 * false` and callers hide the mic.
 *
 * Lifecycle mirrors the Kenso composer: `preparing` while permission and the
 * recognizer spin up (never show a recording state yet), `listening` once
 * audio is actually live. Pauses don't end the session; the user taps accept
 * or cancel. If the browser ends recognition on its own (iOS does after a
 * long silence), whatever was heard is accepted automatically.
 */

export type DictationPhase = 'idle' | 'preparing' | 'listening';

interface RecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onstart: (() => void) | null;
  onresult: ((event: RecognitionEvent) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

interface RecognitionEvent {
  resultIndex: number;
  results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>;
}

type RecognitionCtor = new () => RecognitionLike;

function recognitionCtor(): RecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

const BENIGN_ERRORS = new Set(['no-speech', 'aborted']);

export interface Dictation {
  supported: boolean;
  phase: DictationPhase;
  /** Everything heard so far in this session, interim words included. */
  transcript: string;
  error: string | null;
  start: () => void;
  /** Stop and hand the transcript to `onAccept`. */
  accept: () => void;
  /** Stop and throw the transcript away. */
  cancel: () => void;
}

export function useDictation(onAccept: (text: string) => void): Dictation {
  const [supported] = useState(() => recognitionCtor() !== null);
  const [phase, setPhase] = useState<DictationPhase>('idle');
  const [transcript, setTranscript] = useState('');
  const [error, setError] = useState<string | null>(null);
  const recognizer = useRef<RecognitionLike | null>(null);
  // Final segments are kept apart from the interim tail so a correction from
  // the recognizer replaces only the words still in flight.
  const finalText = useRef('');
  const interimText = useRef('');
  const outcome = useRef<'accept' | 'cancel' | null>(null);
  const acceptRef = useRef(onAccept);

  useEffect(() => {
    acceptRef.current = onAccept;
  }, [onAccept]);

  useEffect(() => {
    return () => {
      recognizer.current?.abort();
      recognizer.current = null;
    };
  }, []);

  const reset = useCallback(() => {
    finalText.current = '';
    interimText.current = '';
    setTranscript('');
  }, []);

  const start = useCallback(() => {
    const Ctor = recognitionCtor();
    if (!Ctor || recognizer.current) return;
    setError(null);
    reset();
    outcome.current = null;
    setPhase('preparing');

    const rec = new Ctor();
    rec.lang = navigator.language || 'en-US';
    rec.continuous = true;
    rec.interimResults = true;
    rec.onstart = () => setPhase('listening');
    rec.onresult = (event) => {
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const result = event.results[i];
        const text = result[0]?.transcript ?? '';
        if (result.isFinal) finalText.current = `${finalText.current} ${text}`.trim();
        else interim += text;
      }
      interimText.current = interim.trim();
      setTranscript(`${finalText.current} ${interimText.current}`.trim());
    };
    rec.onerror = (event) => {
      if (BENIGN_ERRORS.has(event.error)) return;
      outcome.current = 'cancel';
      setError(
        event.error === 'not-allowed' || event.error === 'service-not-allowed'
          ? 'Microphone access is off for this site. Allow it in your browser settings to dictate.'
          : "Couldn't hear you. Try again.",
      );
    };
    rec.onend = () => {
      recognizer.current = null;
      const heard = `${finalText.current} ${interimText.current}`.trim();
      // Ended on its own (silence) or by accept: keep the words. Cancelled: drop them.
      if (outcome.current !== 'cancel' && heard) acceptRef.current(heard);
      outcome.current = null;
      reset();
      setPhase('idle');
    };
    recognizer.current = rec;
    try {
      rec.start();
    } catch {
      recognizer.current = null;
      setPhase('idle');
      setError('Dictation is unavailable right now.');
    }
  }, [reset]);

  const accept = useCallback(() => {
    if (!recognizer.current) return;
    outcome.current = 'accept';
    recognizer.current.stop();
  }, []);

  const cancel = useCallback(() => {
    if (!recognizer.current) return;
    outcome.current = 'cancel';
    recognizer.current.abort();
  }, []);

  return { supported, phase, transcript, error, start, accept, cancel };
}
