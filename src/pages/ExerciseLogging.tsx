import { useState, useRef, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import type { LiftSession, LoggedSet, PlanAdjustment, ProgressionPhase, RecommendedPlanSet, RecentLift, RecentLiftsResponse, HistorySession } from '../types/session';
import TemporaryOverlay from '../components/TemporaryOverlay';
import SetLoggingForm from '../components/SetLoggingForm';
import LoadingOverlay from '../components/LoadingOverlay';
import IncompleteSetModal from '../components/IncompleteSetModal';
import RecentLiftsSection from '../components/RecentLiftsSection';
import { exerciseAlternates } from '../data/exerciseAlternates';
import { isSledExercise, supportsAssistedMode, usesPlateInputMode } from '../data/plateModeExercises';
import { validateLiftWeight, validateReps } from '../utils/validateSetInput';
import { supabase } from '../utils/supabaseClient';

interface ExerciseLoggingProps {
  session: LiftSession;
  onUpdateSession: (session: LiftSession) => void;
}

const ADD_SWAP_OPTION_VALUE = '__add_custom_swap__';
/** Hack squat / leg press sled weight (lbs) when none is entered. */
const DEFAULT_SLED_WEIGHT = 100;

function IconChevronLeft(): React.JSX.Element {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <polyline points="15 18 9 12 15 6" />
    </svg>
  );
}

function IconSwap(): React.JSX.Element {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <polyline points="17 1 21 5 17 9" />
      <path d="M3 11V9a4 4 0 0 1 4-4h14" />
      <polyline points="7 23 3 19 7 15" />
      <path d="M21 13v2a4 4 0 0 1-4 4H3" />
    </svg>
  );
}

function normalizeSwapName(name: string): string {
  return name.trim().toLocaleLowerCase();
}

function isMissingColumnError(error: unknown, columnName: string): boolean {
  if (!error || typeof error !== 'object') return false;
  const e = error as { code?: unknown; message?: unknown; details?: unknown };
  if (String(e.code ?? '') === '42703') return true;
  const message = String(e.message ?? '');
  const details = String(e.details ?? '');
  return message.includes(columnName) || details.includes(columnName);
}

function isUniqueViolation(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const e = error as { code?: unknown };
  return String(e.code ?? '') === '23505';
}

function ExerciseLogging({ session, onUpdateSession }: ExerciseLoggingProps): React.JSX.Element {
  const { exerciseIndex } = useParams<{ exerciseIndex: string }>();
  const navigate = useNavigate();
  const index = Number(exerciseIndex);
  const exercise = session.exercises[index];
  const weightRef = useRef<HTMLInputElement>(null);

  const [weight, setWeight] = useState('');
  const [reps, setReps] = useState('');
  const [rir, setRir] = useState('');
  const [plate45, setPlate45] = useState('');
  const [plate35, setPlate35] = useState('');
  const [plate25, setPlate25] = useState('');
  const [plate10, setPlate10] = useState('');
  const [plate5, setPlate5] = useState('');
  const [plate2_5, setPlate2_5] = useState('');
  const [activePlates, setActivePlates] = useState<Set<string>>(new Set(['45']));
  const [sled, setSled] = useState('100');
  const [isAssisted, setIsAssisted] = useState(false);
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [overlayMsg, setOverlayMsg] = useState('');
  const [showOverlay, setShowOverlay] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showIncompleteModal, setShowIncompleteModal] = useState(false);
  const [recentLifts, setRecentLifts] = useState<RecentLift[]>([]);
  const [lastTrained, setLastTrained] = useState<string | undefined>();
  const [previousNote, setPreviousNote] = useState<string | undefined>();
  const [previousExerciseNote, setPreviousExerciseNote] = useState<string | undefined>();
  const [recommendedPlan, setRecommendedPlan] = useState<RecommendedPlanSet[] | null>(null);
  const [planRationale, setPlanRationale] = useState<string | undefined>();
  const [planAdjustments, setPlanAdjustments] = useState<PlanAdjustment[]>([]);
  const [planPhase, setPlanPhase] = useState<ProgressionPhase | undefined>();
  const [sessionHistory, setSessionHistory] = useState<HistorySession[]>([]);
  const [recentLiftsLoading, setRecentLiftsLoading] = useState(false);
  const [selectedExerciseName, setSelectedExerciseName] = useState(
    exercise?.activeName ?? exercise?.name ?? '',
  );
  const [showSwapOptions, setShowSwapOptions] = useState(false);
  const [showAddSwapInput, setShowAddSwapInput] = useState(false);
  const [customSwapName, setCustomSwapName] = useState('');
  const [customSwapOptions, setCustomSwapOptions] = useState<string[]>([]);
  const [isSavingSwap, setIsSavingSwap] = useState(false);
  const [setInputError, setSetInputError] = useState<string | null>(null);
  const overlayTimer = useRef<number>(0);

  // Exercises already logged in this workout. The server weighs their extra
  // fatigue against what preceded this exercise last time.
  const todayUpstream = JSON.stringify(
    session.exercises
      .filter((ex, i) => i !== index && ex.sets.length > 0)
      .map((ex) => ({ e: ex.activeName ?? ex.name, s: ex.sets.map((set) => [set.weight, set.reps, set.rir]) })),
  );

  function clearSetInputError(): void {
    setSetInputError(null);
  }

  useEffect(() => {
    const queryExerciseName = selectedExerciseName.trim();
    if (!queryExerciseName) return;
    setRecentLiftsLoading(true);
    setRecentLifts([]);
    setLastTrained(undefined);
    setPreviousNote(undefined);
    setPreviousExerciseNote(undefined);
    setRecommendedPlan(null);
    setPlanRationale(undefined);
    setPlanAdjustments([]);
    setPlanPhase(undefined);
    setSessionHistory([]);
    const targetSets = exercise?.targetSets ?? 3;
    const repRangeQuery = exercise?.targetRepRange ?? (exercise?.targetReps != null ? String(exercise.targetReps) : '');
    const progressionMethod = session.progressionMethod ?? 'van';
    (async () => {
      try {
        const session = await supabase.auth.getSession();
        const token = session.data.session?.access_token;
        const response = await fetch(
          `/api/getRecentLifts?exercise=${encodeURIComponent(queryExerciseName)}&targetSets=${targetSets}&repRange=${encodeURIComponent(repRangeQuery)}&today=${encodeURIComponent(todayUpstream)}&method=${encodeURIComponent(progressionMethod)}`,
          {
            cache: 'no-store',
            headers: token ? { Authorization: `Bearer ${token}` } : {},
          },
        );
        const data: RecentLiftsResponse = response.ok ? await response.json() : { sets: [] };
        const mappedRecentLifts = Array.isArray(data.sets) ? data.sets : [];
        const mappedLastTrained = typeof data.lastTrained === 'string' && data.lastTrained ? data.lastTrained : undefined;
        const mappedPreviousNote = typeof data.previousNote === 'string' && data.previousNote ? data.previousNote : undefined;
        const mappedRecommendedPlan = Array.isArray(data.recommendedPlan) ? data.recommendedPlan : null;
        const mappedSessionHistory = Array.isArray(data.sessionHistory) ? data.sessionHistory : [];
        setRecentLifts(mappedRecentLifts);
        setLastTrained(mappedLastTrained);
        setPreviousNote(mappedPreviousNote);
        setPreviousExerciseNote(
          typeof data.previousExerciseNote === 'string' && data.previousExerciseNote ? data.previousExerciseNote : undefined,
        );
        setRecommendedPlan(mappedRecommendedPlan);
        setPlanRationale(typeof data.planRationale === 'string' && data.planRationale ? data.planRationale : undefined);
        setPlanAdjustments(Array.isArray(data.planAdjustments) ? data.planAdjustments : []);
        setPlanPhase(data.planPhase);
        setSessionHistory(mappedSessionHistory);
      } catch {
        setRecentLifts([]);
        setSessionHistory([]);
      } finally {
        setRecentLiftsLoading(false);
      }
    })();
  }, [selectedExerciseName, exercise?.targetSets, exercise?.targetRepRange, exercise?.targetReps, todayUpstream]);

  useEffect(() => {
    if (!exercise?.name) return;
    setSelectedExerciseName(exercise.activeName ?? exercise.name);
    setShowSwapOptions(false);
    setShowAddSwapInput(false);
    setCustomSwapName('');
  }, [exercise?.name, exercise?.activeName, session.startedAt]);

  useEffect(() => {
    if (!exercise?.name) return;
    let cancelled = false;
    (async () => {
      const authResult = await supabase.auth.getUser();
      const userId = authResult.data.user?.id;
      if (!userId) {
        if (!cancelled) setCustomSwapOptions([]);
        return;
      }
      // Show the admin-curated global swaps plus this user's own personal swaps.
      const swapScope = `is_global.eq.true,user_id.eq.${userId}`;
      const primaryResult = await supabase
        .from('exercise_swaps')
        .select('swap_exercise_name,updated_at,created_at')
        .eq('base_exercise_name', exercise.name)
        .or(swapScope)
        .order('updated_at', { ascending: false })
        .order('created_at', { ascending: false });
      let data: Array<{ swap_exercise_name?: unknown }> | null = primaryResult.data as Array<{ swap_exercise_name?: unknown }> | null;
      let error: unknown = primaryResult.error;
      if (error && isMissingColumnError(error, 'updated_at')) {
        const fallbackResult = await supabase
          .from('exercise_swaps')
          .select('swap_exercise_name,created_at')
          .eq('base_exercise_name', exercise.name)
          .or(swapScope)
          .order('created_at', { ascending: false });
        data = fallbackResult.data as Array<{ swap_exercise_name?: unknown }> | null;
        error = fallbackResult.error;
      }
      if (cancelled) return;

      if (!error && Array.isArray(data)) {
        const deduped = new Map<string, string>();
        for (const row of data) {
          const candidate = typeof row.swap_exercise_name === 'string' ? row.swap_exercise_name.trim() : '';
          if (!candidate) continue;
          const key = normalizeSwapName(candidate);
          if (!deduped.has(key)) deduped.set(key, candidate);
        }
        setCustomSwapOptions(Array.from(deduped.values()));
        return;
      }

      if (!isMissingColumnError(error, 'swap_exercise_name')) {
        setCustomSwapOptions([]);
        return;
      }

      const baseExerciseLookup = await supabase
        .from('exercises')
        .select('id')
        .eq('name', exercise.name)
        .maybeSingle();
      const baseExerciseId = baseExerciseLookup.data?.id ? String(baseExerciseLookup.data.id) : '';
      if (!baseExerciseId) {
        setCustomSwapOptions([]);
        return;
      }

      const legacyRows = await supabase
        .from('exercise_swaps')
        .select('substitute_exercise_id')
        .eq('user_id', userId)
        .eq('original_exercise_id', baseExerciseId)
        .order('created_at', { ascending: true });
      if (legacyRows.error || !Array.isArray(legacyRows.data)) {
        setCustomSwapOptions([]);
        return;
      }

      const substituteIds = legacyRows.data
        .map((row) => String(row.substitute_exercise_id ?? '').trim())
        .filter((id) => id.length > 0);
      if (substituteIds.length === 0) {
        setCustomSwapOptions([]);
        return;
      }

      const exerciseRows = await supabase
        .from('exercises')
        .select('id,name')
        .in('id', substituteIds);
      if (exerciseRows.error || !Array.isArray(exerciseRows.data)) {
        setCustomSwapOptions([]);
        return;
      }

      const idToName = new Map<string, string>();
      for (const row of exerciseRows.data) {
        const id = String(row.id ?? '').trim();
        const name = typeof row.name === 'string' ? row.name.trim() : '';
        if (id && name) idToName.set(id, name);
      }

      const deduped = new Map<string, string>();
      for (const id of substituteIds) {
        const name = idToName.get(id);
        if (!name) continue;
        const key = normalizeSwapName(name);
        if (!deduped.has(key)) deduped.set(key, name);
      }
      setCustomSwapOptions(Array.from(deduped.values()));
    })();
    return () => {
      cancelled = true;
    };
  }, [exercise?.name, session.startedAt]);

  const inputMode: 'weight' | 'plates' = usesPlateInputMode(selectedExerciseName) ? 'plates' : 'weight';
  const isPlatesMode = inputMode === 'plates';
  const showSledInput = isPlatesMode && isSledExercise(selectedExerciseName);
  const showAssistedToggle = !isPlatesMode && supportsAssistedMode(selectedExerciseName);
  const baseExerciseName = exercise?.name ?? '';
  const defaultAlternateExercises = exerciseAlternates[baseExerciseName] ?? [];
  const allAlternateExercises = Array.from(
    new Map(
      [...defaultAlternateExercises, ...customSwapOptions]
        .map((name) => name.trim())
        .filter((name) => name.length > 0)
        .map((name) => [normalizeSwapName(name), name] as const),
    ).values(),
  );

  useEffect(() => {
    if (!isPlatesMode) return;
    setSled((current) => {
      if (!showSledInput) return '';
      return current.trim() === '' ? '100' : current;
    });
  }, [isPlatesMode, showSledInput]);

  useEffect(() => {
    setIsAssisted(false);
  }, [selectedExerciseName]);

  if (!exercise) {
    return (
      <div className="page">
        <h1>Exercise not found</h1>
      </div>
    );
  }

  const listPath = `/lift/${encodeURIComponent(session.split)}/${encodeURIComponent(session.day)}`;
  const loggedSets = exercise.sets.length;
  const totalSets = exercise.targetSets;
  const repRange = exercise.targetRepRange ?? (exercise.targetReps != null ? String(exercise.targetReps) : '-');

  function computePlateWeight(): number {
    const p45 = Number(plate45);
    const p35 = Number(plate35);
    const p25 = Number(plate25);
    const p10 = Number(plate10);
    const p5 = Number(plate5);
    const p2_5 = Number(plate2_5);
    const s = showSledInput ? Number(sled) : 0;
    const perSide = (45 * (Number.isFinite(p45) ? p45 : 0))
      + (35 * (Number.isFinite(p35) ? p35 : 0))
      + (25 * (Number.isFinite(p25) ? p25 : 0))
      + (10 * (Number.isFinite(p10) ? p10 : 0))
      + (5 * (Number.isFinite(p5) ? p5 : 0))
      + (2.5 * (Number.isFinite(p2_5) ? p2_5 : 0));
    return perSide * 2 + (showSledInput && Number.isFinite(s) ? s : 0);
  }

  function clearPlateState(): void {
    setPlate45('');
    setPlate35('');
    setPlate25('');
    setPlate10('');
    setPlate5('');
    setPlate2_5('');
    setActivePlates(new Set(['45']));
    setSled(showSledInput ? '100' : '');
  }

  function handleTogglePlate(denom: string): void {
    setActivePlates((prev) => {
      const next = new Set(prev);
      if (next.has(denom)) {
        next.delete(denom);
        if (denom === '35') setPlate35('');
        else if (denom === '25') setPlate25('');
        else if (denom === '10') setPlate10('');
        else if (denom === '5') setPlate5('');
        else if (denom === '2.5') setPlate2_5('');
      } else {
        next.add(denom);
      }
      return next;
    });
  }

  function populatePlateFormFromSet(s: LoggedSet): void {
    const plateData = s.plateData;
    const readCount = (flat: number | undefined, fromData: number | undefined): number => {
      const value = flat ?? fromData ?? 0;
      return Number.isFinite(value) ? value : 0;
    };
    const p45 = readCount(s.plate45, plateData?.plate45);
    const p35 = readCount(s.plate35, plateData?.plate35);
    const p25 = readCount(s.plate25, plateData?.plate25);
    const p10 = readCount(s.plate10, plateData?.plate10);
    const p5 = readCount(s.plate5, plateData?.plate5);
    const p2_5 = readCount(s.plate2_5, plateData?.plate2_5);
    setPlate45(p45 > 0 ? String(p45) : '');
    setPlate35(p35 > 0 ? String(p35) : '');
    setPlate25(p25 > 0 ? String(p25) : '');
    setPlate10(p10 > 0 ? String(p10) : '');
    setPlate5(p5 > 0 ? String(p5) : '');
    setPlate2_5(p2_5 > 0 ? String(p2_5) : '');
    const next = new Set<string>(['45']);
    if (p35 > 0) next.add('35');
    if (p25 > 0) next.add('25');
    if (p10 > 0) next.add('10');
    if (p5 > 0) next.add('5');
    if (p2_5 > 0) next.add('2.5');
    setActivePlates(next);
    setSled(showSledInput ? (s.sled != null ? String(s.sled) : (plateData ? String(plateData.sled) : '100')) : '');
  }

  function flashOverlay(msg: string): void {
    setOverlayMsg(msg);
    setShowOverlay(true);
    window.clearTimeout(overlayTimer.current);
    overlayTimer.current = window.setTimeout(() => setShowOverlay(false), 1050);
  }

  function updateExercise(updatedSets: LoggedSet[], completed?: boolean): void {
    const updated = session.exercises.map((ex, i) =>
      i === index
        ? {
          ...ex,
          activeName: selectedExerciseName,
          sets: updatedSets,
          completed: completed ?? ex.completed,
        }
        : ex,
    );
    onUpdateSession({ ...session, exercises: updated });
  }

  function updateExerciseNote(note: string): void {
    const updated = session.exercises.map((ex, i) =>
      i === index ? { ...ex, note: note.trim().length > 0 ? note : undefined } : ex,
    );
    onUpdateSession({ ...session, exercises: updated });
  }

  function handleExerciseSwap(nextExercise: string): void {
    setSelectedExerciseName(nextExercise);
    const updated = session.exercises.map((ex, i) =>
      i === index ? { ...ex, activeName: nextExercise } : ex,
    );
    onUpdateSession({ ...session, exercises: updated });

    const willBePlatesMode = usesPlateInputMode(nextExercise);
    setWeight('');
    setIsAssisted(false);
    setPlate45('');
    setPlate35('');
    setPlate25('');
    setPlate10('');
    setPlate5('');
    setPlate2_5('');
    setActivePlates(new Set(['45']));
    setSled(willBePlatesMode && isSledExercise(nextExercise) ? '100' : '');
    setEditingIndex(null);
  }

  async function ensureExerciseIdByName(exerciseName: string): Promise<string | null> {
    const trimmedName = exerciseName.trim();
    if (!trimmedName) return null;

    const existing = await supabase
      .from('exercises')
      .select('id')
      .eq('name', trimmedName)
      .maybeSingle();
    if (existing.data?.id) return String(existing.data.id);

    const inserted = await supabase
      .from('exercises')
      .insert({ name: trimmedName })
      .select('id')
      .single();
    if (inserted.data?.id) return String(inserted.data.id);

    // If another request inserted the row first, read it again.
    const retry = await supabase
      .from('exercises')
      .select('id')
      .eq('name', trimmedName)
      .maybeSingle();
    if (retry.data?.id) return String(retry.data.id);

    return null;
  }

  async function handleSaveCustomSwap(): Promise<void> {
    const trimmedSwapName = customSwapName.trim();
    if (!trimmedSwapName) {
      flashOverlay('Enter exercise name');
      return;
    }
    const duplicateExists = [baseExerciseName, ...allAlternateExercises]
      .some((name) => normalizeSwapName(name) === normalizeSwapName(trimmedSwapName));
    if (duplicateExists) {
      flashOverlay('Swap already exists for this exercise');
      return;
    }
    if (isSavingSwap) return;
    setIsSavingSwap(true);
    try {
      const authResult = await supabase.auth.getUser();
      const userId = authResult.data.user?.id;
      if (!userId) {
        flashOverlay('You must be logged in to save swaps');
        return;
      }
      const { error } = await supabase
        .from('exercise_swaps')
        .insert({
          user_id: userId,
          base_exercise_name: baseExerciseName,
          swap_exercise_name: trimmedSwapName,
          updated_at: new Date().toISOString(),
        });

      if (error && !isMissingColumnError(error, 'swap_exercise_name')) {
        if (isUniqueViolation(error)) {
          flashOverlay('Swap already exists for this exercise');
          return;
        }
        flashOverlay('Could not save swap');
        return;
      }

      if (error && isMissingColumnError(error, 'swap_exercise_name')) {
        const baseExerciseId = await ensureExerciseIdByName(baseExerciseName);
        const swapExerciseId = await ensureExerciseIdByName(trimmedSwapName);
        if (!baseExerciseId || !swapExerciseId) {
          flashOverlay('Could not save swap');
          return;
        }

        const legacyInsert = await supabase
          .from('exercise_swaps')
          .insert({
            user_id: userId,
            original_exercise_id: baseExerciseId,
            substitute_exercise_id: swapExerciseId,
          });
        if (legacyInsert.error) {
          if (isUniqueViolation(legacyInsert.error)) {
            flashOverlay('Swap already exists for this exercise');
            return;
          }
          flashOverlay('Could not save swap');
          return;
        }
      }

      setCustomSwapOptions((current) => {
        const hasName = current.some((name) => normalizeSwapName(name) === normalizeSwapName(trimmedSwapName));
        return hasName ? current : [...current, trimmedSwapName];
      });
      setCustomSwapName('');
      setShowAddSwapInput(false);
      handleExerciseSwap(trimmedSwapName);
    } finally {
      setIsSavingSwap(false);
    }
  }

  function parseRir(): number {
    return rir.trim() === '' ? 0 : (parseInt(rir, 10) || 0);
  }

  function parseWeightInput(value: string): number {
    return parseFloat(value);
  }

  function doneSave(): void {
    weightRef.current?.focus({ preventScroll: true });
    setTimeout(() => setIsSubmitting(false), 500);
  }

  function handleAddSet(): LoggedSet[] | undefined {
    let normalizedWeight: number;
    let p45 = 0;
    let p35 = 0;
    let p25 = 0;
    let p10 = 0;
    let p5 = 0;
    let p2_5 = 0;
    let s = 0;
    if (isPlatesMode) {
      p45 = Number(plate45);
      p35 = Number(plate35);
      p25 = Number(plate25);
      p10 = Number(plate10);
      p5 = Number(plate5);
      p2_5 = activePlates.has('2.5') ? Number(plate2_5) : 0;
      s = showSledInput ? Number(sled) : 0;
      if (!Number.isFinite(p45) || p45 < 0 || !Number.isFinite(p35) || p35 < 0 || !Number.isFinite(p25) || p25 < 0 || !Number.isFinite(p10) || p10 < 0 || !Number.isFinite(p5) || p5 < 0 || !Number.isFinite(p2_5) || p2_5 < 0 || (showSledInput && (!Number.isFinite(s) || s < 0))) {
        clearSetInputError();
        flashOverlay('Plate counts and sled weight must be 0 or greater');
        return undefined;
      }
      normalizedWeight = computePlateWeight();
    } else {
      const rawWeight = parseWeightInput(weight);
      if (!Number.isFinite(rawWeight)) {
        clearSetInputError();
        flashOverlay('Weight and Reps are required');
        return undefined;
      }
      normalizedWeight = isAssisted ? -Math.abs(rawWeight) : rawWeight;
    }
    const normalizedReps = Number(reps);
    const normalizedRir = rir === '' ? 0 : Number(rir);
    if (!Number.isFinite(normalizedReps) || normalizedReps <= 0) {
      clearSetInputError();
      flashOverlay('Reps are required and must be greater than 0');
      return undefined;
    }
    const repsCheck = validateReps(normalizedReps);
    if (!repsCheck.valid) {
      setSetInputError(repsCheck.message ?? 'Invalid reps.');
      return undefined;
    }
    const weightCheck = validateLiftWeight(Math.abs(normalizedWeight));
    if (!weightCheck.valid) {
      setSetInputError(weightCheck.message ?? 'Invalid weight.');
      return undefined;
    }
    setSetInputError(null);
    if (isSubmitting) return undefined;
    setIsSubmitting(true);
    const rid = Number.isFinite(normalizedRir) && normalizedRir >= 0 ? normalizedRir : 0;
    const newSet: LoggedSet = isPlatesMode
      ? {
        weight: normalizedWeight,
        reps: normalizedReps,
        rir: rid,
        plate45: Math.trunc(p45),
        plate35: Math.trunc(p35),
        plate25: Math.trunc(p25),
        plate10: Math.trunc(p10),
        plate5: Math.trunc(p5),
        plate2_5: Math.trunc(p2_5),
        ...(showSledInput ? { sled: s } : {}),
        plateData: {
          plate45: Math.trunc(p45),
          plate35: Math.trunc(p35),
          plate25: Math.trunc(p25),
          plate10: Math.trunc(p10),
          plate5: Math.trunc(p5),
          plate2_5: Math.trunc(p2_5),
          sled: showSledInput ? s : 0,
        },
      }
      : { weight: normalizedWeight, reps: normalizedReps, rir: rid };
    const newSets = [...exercise.sets, newSet];
    updateExercise(newSets);
    if (isPlatesMode) clearPlateState();
    else setWeight('');
    setReps('');
    setRir('');
    doneSave();
    return newSets;
  }

  function handleSaveEdit(): void {
    if (editingIndex === null) return;
    const rawWeight = parseWeightInput(weight);
    const r = Number(reps);
    if (!Number.isFinite(rawWeight)) {
      clearSetInputError();
      flashOverlay('Weight is required');
      return;
    }
    if (!Number.isFinite(r) || r <= 0) {
      clearSetInputError();
      flashOverlay('Reps must be greater than 0');
      return;
    }
    const repsCheck = validateReps(r);
    if (!repsCheck.valid) {
      setSetInputError(repsCheck.message ?? 'Invalid reps.');
      return;
    }
    const w = isAssisted ? -Math.abs(rawWeight) : rawWeight;
    const weightCheck = validateLiftWeight(Math.abs(w));
    if (!weightCheck.valid) {
      setSetInputError(weightCheck.message ?? 'Invalid weight.');
      return;
    }
    setSetInputError(null);
    if (isSubmitting) return;
    setIsSubmitting(true);
    const updated = exercise.sets.map((s, i) =>
      i === editingIndex ? { ...s, weight: w, reps: r, rir: parseRir() } : s,
    );
    updateExercise(updated);
    setWeight('');
    setReps('');
    setRir('');
    setEditingIndex(null);
    doneSave();
  }

  function doFinish(setsToUse: LoggedSet[]): void {
    updateExercise(setsToUse, true);
    navigate(listPath);
  }

  function handleFinish(): void {
    const normalizedReps = Number(reps);
    let bothValid: boolean;
    let bothEmpty: boolean;
    if (isPlatesMode) {
      const p45 = Number(plate45);
      const p35 = Number(plate35);
      const p25 = Number(plate25);
      const p10 = Number(plate10);
      const p5 = Number(plate5);
      const p2_5 = activePlates.has('2.5') ? Number(plate2_5) : 0;
      const s = showSledInput ? Number(sled) : 0;
      bothValid = Number.isFinite(p45) && p45 >= 0 && Number.isFinite(p35) && p35 >= 0 && Number.isFinite(p25) && p25 >= 0 && Number.isFinite(p10) && p10 >= 0 && Number.isFinite(p5) && p5 >= 0 && Number.isFinite(p2_5) && p2_5 >= 0 && (!showSledInput || (Number.isFinite(s) && s >= 0)) && Number.isFinite(normalizedReps) && normalizedReps > 0;
      const hasReps = reps.trim() !== '';
      const hasPlateCounts = p45 > 0 || p35 > 0 || p25 > 0 || p10 > 0 || p5 > 0 || p2_5 > 0;
      const hasSledOverride = showSledInput && sled.trim() !== '' && s > 0 && s !== 100;
      const hasPlates = hasPlateCounts || hasSledOverride;
      bothEmpty = !hasReps && !hasPlates;
    } else {
      const normalizedWeight = parseWeightInput(weight);
      bothValid = Number.isFinite(normalizedWeight) && Number.isFinite(normalizedReps) && normalizedReps > 0;
      const hasWeight = weight.trim() !== '';
      const hasReps = reps.trim() !== '';
      bothEmpty = !hasWeight && !hasReps;
    }

    if (bothValid && !isSubmitting) {
      const newSets = handleAddSet();
      if (newSets) {
        doFinish(newSets);
      }
    } else if (!bothEmpty) {
      setShowIncompleteModal(true);
    } else {
      doFinish(exercise.sets);
    }
  }

  function handleDiscardAndFinish(): void {
    setWeight('');
    setReps('');
    setRir('');
    if (isPlatesMode) clearPlateState();
    setShowIncompleteModal(false);
    doFinish(exercise.sets);
  }

  function formatLastTrainedDate(dateStr: string): string {
    const parts = dateStr.split('-');
    if (parts.length < 3) return dateStr;
    const [year, month, day] = parts;
    const localDate = new Date(Number(year), Number(month) - 1, Number(day));
    if (isNaN(localDate.getTime())) return dateStr;
    const now = new Date();
    const includeYear = localDate.getFullYear() !== now.getFullYear();
    return localDate.toLocaleDateString(undefined, {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      ...(includeYear ? { year: 'numeric' } : {}),
    });
  }

  const exerciseDone = totalSets > 0 && loggedSets >= totalSets;
  const progressPct = totalSets > 0 ? Math.min(100, (loggedSets / totalSets) * 100) : 0;

  return (
    <div className="page selection-page workout-page logging-page">
      <div className="selection-header">
        <button
          type="button"
          className="selection-back"
          onClick={() => navigate(listPath)}
          aria-label="Back to workout"
        >
          <IconChevronLeft />
        </button>
        <div className="selection-heading">
          <p className="selection-kicker">
            {session.day} &middot; Exercise {index + 1} of {session.exercises.length}
          </p>
          <h1 className="selection-title">{selectedExerciseName}</h1>
        </div>
      </div>

      <section
        className={`workout-progress logging-hero dash-animate ${exerciseDone ? 'workout-progress--done' : ''}`}
        aria-label="Exercise progress"
      >
        {selectedExerciseName !== baseExerciseName && (
          <p className="logging-substitute">Substitute for {baseExerciseName}</p>
        )}
        <div className="workout-progress-row">
          <div className="workout-progress-count">
            <span className="workout-progress-value">{loggedSets}</span>
            <span className="workout-progress-total">/ {totalSets} sets</span>
          </div>
          <span className="logging-target">{totalSets} &times; {repRange} reps</span>
        </div>
        <div className="workout-progress-track" role="progressbar" aria-valuemin={0} aria-valuemax={totalSets} aria-valuenow={loggedSets}>
          <div className="workout-progress-fill" style={{ width: `${progressPct}%` }} />
        </div>
        <div className="logging-meta-row">
          <p className="workout-progress-sub logging-last-trained">
            <span className="exercise-last-trained-label">Last trained: </span>
            {recentLiftsLoading ? (
              <span className="exercise-last-trained-spinner" aria-hidden />
            ) : lastTrained ? (
              formatLastTrainedDate(lastTrained)
            ) : (
              'n/a'
            )}
          </p>
          <button
            type="button"
            className={`logging-swap-toggle ${showSwapOptions ? 'logging-swap-toggle--open' : ''}`}
            onClick={() => setShowSwapOptions((prev) => !prev)}
            disabled={isSubmitting || isSavingSwap}
            aria-expanded={showSwapOptions}
          >
            <IconSwap />
            <span>{showSwapOptions ? 'Close' : 'Swap'}</span>
          </button>
        </div>
        {showSwapOptions && (
          <div className="exercise-swap logging-swap">
            <label className="input-label exercise-swap-label">
              Select exercise
              <select
                className="input-field exercise-swap-select"
                value={selectedExerciseName}
                onChange={(e) => {
                  const nextValue = e.target.value;
                  if (nextValue === ADD_SWAP_OPTION_VALUE) {
                    setShowAddSwapInput(true);
                    return;
                  }
                  handleExerciseSwap(nextValue);
                }}
                disabled={isSubmitting || isSavingSwap}
              >
                <option value={baseExerciseName}>{baseExerciseName}</option>
                {allAlternateExercises.map((alt) => (
                  <option key={alt} value={alt}>{alt}</option>
                ))}
                <option value={ADD_SWAP_OPTION_VALUE}>Add Swap</option>
              </select>
            </label>
            {showAddSwapInput && (
              <div className="exercise-swap-add">
                <input
                  className="input-field exercise-swap-add-input"
                  type="text"
                  value={customSwapName}
                  onChange={(e) => setCustomSwapName(e.target.value)}
                  placeholder="Enter exercise name"
                  disabled={isSubmitting || isSavingSwap}
                />
                <div className="exercise-swap-add-actions">
                  <button
                    type="button"
                    className="skip-button"
                    onClick={handleSaveCustomSwap}
                    disabled={isSubmitting || isSavingSwap}
                  >
                    Save
                  </button>
                  <button
                    type="button"
                    className="skip-button"
                    onClick={() => {
                      setShowAddSwapInput(false);
                      setCustomSwapName('');
                    }}
                    disabled={isSubmitting || isSavingSwap}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      <div className="logging-section dash-animate" style={{ animationDelay: '70ms' }}>
      <RecentLiftsSection
        recentLifts={recentLifts}
        loading={recentLiftsLoading}
        previousNote={previousNote}
        previousExerciseNote={previousExerciseNote}
        recommendedPlan={recommendedPlan}
        planRationale={planRationale}
        planAdjustments={planAdjustments}
        planPhase={planPhase}
        targetSets={totalSets}
        inputMode={inputMode}
        sledBarWeight={isSledExercise(selectedExerciseName) ? Number(sled) || DEFAULT_SLED_WEIGHT : 45}
        sessionHistory={sessionHistory}
        exerciseNote={exercise.note ?? ''}
        onExerciseNoteChange={updateExerciseNote}
        noteDisabled={isSubmitting}
      />
      </div>
      <div className="logging-section logging-form dash-animate" style={{ animationDelay: '140ms' }}>
      <SetLoggingForm
        sets={exercise.sets}
        weight={weight}
        reps={reps}
        rir={rir}
        weightRef={weightRef}
        inputMode={inputMode}
        showSledInput={showSledInput}
        plate45={plate45}
        plate35={plate35}
        plate25={plate25}
        plate10={plate10}
        plate5={plate5}
        plate2_5={plate2_5}
        sled={sled}
        activePlates={activePlates}
        onTogglePlate={(denom) => { clearSetInputError(); handleTogglePlate(denom); }}
        showAssistedToggle={showAssistedToggle}
        isAssisted={isAssisted}
        onAssistedChange={(v) => { clearSetInputError(); setIsAssisted(v); }}
        onWeightChange={(v) => { clearSetInputError(); setWeight(v); }}
        onRepsChange={(v) => { clearSetInputError(); setReps(v); }}
        onRirChange={(v) => { clearSetInputError(); setRir(v); }}
        onPlate45Change={(v) => { clearSetInputError(); setPlate45(v); }}
        onPlate35Change={(v) => { clearSetInputError(); setPlate35(v); }}
        onPlate25Change={(v) => { clearSetInputError(); setPlate25(v); }}
        onPlate10Change={(v) => { clearSetInputError(); setPlate10(v); }}
        onPlate5Change={(v) => { clearSetInputError(); setPlate5(v); }}
        onPlate2_5Change={(v) => { clearSetInputError(); setPlate2_5(v); }}
        onSledChange={(v) => { clearSetInputError(); setSled(v); }}
        editingIndex={editingIndex}
        isSubmitting={isSubmitting}
        inputError={setInputError}
        onEdit={(i) => {
          clearSetInputError();
          const s = exercise.sets[i];
          const editAssisted = showAssistedToggle && s.weight < 0;
          setIsAssisted(editAssisted);
          setWeight(String(editAssisted ? Math.abs(s.weight) : s.weight));
          setReps(String(s.reps));
          setRir(String(s.rir));
          if (isPlatesMode) populatePlateFormFromSet(s);
          setEditingIndex(i);
        }}
        onDuplicate={(i) => {
          clearSetInputError();
          const s = exercise.sets[i];
          const dupAssisted = showAssistedToggle && s.weight < 0;
          setIsAssisted(dupAssisted);
          setWeight(String(dupAssisted ? Math.abs(s.weight) : s.weight));
          setReps(String(s.reps));
          setRir(String(s.rir));
          setEditingIndex(null);
          if (isPlatesMode) populatePlateFormFromSet(s);
        }}
        onDelete={(i) => {
          clearSetInputError();
          updateExercise(exercise.sets.filter((_, j) => j !== i));
          if (editingIndex === i) {
            setEditingIndex(null);
            setWeight('');
            setReps('');
            setRir('');
            if (isPlatesMode) clearPlateState();
          }
        }}
        onAddSet={handleAddSet}
        onSaveEdit={handleSaveEdit}
        onCancelEdit={() => {
          clearSetInputError();
          setEditingIndex(null);
          setWeight('');
          setReps('');
          setRir('');
          if (isPlatesMode) clearPlateState();
        }}
        onFinish={handleFinish}
      />
      </div>
      <LoadingOverlay visible={isSubmitting} />
      <TemporaryOverlay message={overlayMsg} visible={showOverlay} />
      <IncompleteSetModal visible={showIncompleteModal} onDiscard={handleDiscardAndFinish} onGoBack={() => setShowIncompleteModal(false)} />
    </div>
  );
}

export default ExerciseLogging;
