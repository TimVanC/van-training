import { useState } from 'react';
import { describeGap, type DecayMuscle, type DecayReport } from '../lib/decay.js';

function formatDate(iso: string): string {
  const d = new Date(`${iso}T12:00:00`);
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
}

/** "550 × 10", "BW × 9", "BW+25 × 6", "BW−30 assist × 6". */
function formatSet(weight: number, reps: number, bodyweight: boolean): string {
  if (!bodyweight) return `${weight} × ${reps}`;
  if (weight > 0) return `BW+${weight} × ${reps}`;
  if (weight < 0) return `BW−${Math.abs(weight)} assist × ${reps}`;
  return `BW × ${reps}`;
}

function lossTone(pct: number): string {
  if (pct >= 20) return 'decay-pct--high';
  if (pct >= 10) return 'decay-pct--mid';
  return 'decay-pct--low';
}

function MuscleRow({ muscle }: { muscle: DecayMuscle }): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const calibrated = muscle.events > 0 && muscle.lossPct !== muscle.standardPct;
  return (
    <div className="decay-row">
      <button type="button" className="decay-row-main" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
        <span className="decay-row-left">
          <span className="decay-group">{muscle.group}</span>
          <span className="decay-meta">
            Last trained {formatDate(muscle.lastTrained)} · {describeGap(muscle.daysSince)} ago
          </span>
        </span>
        <span className={`decay-pct ${lossTone(muscle.lossPct)}`}>
          −{muscle.lossPct}%
          {calibrated && <span className="decay-pct-note">avg lifter {muscle.standardPct}%</span>}
        </span>
      </button>
      {open && (
        <div className="decay-detail">
          <p className="decay-detail-note">
            {muscle.events > 0
              ? `${muscle.eventsScope === 'muscle' ? `From ${muscle.events} ${muscle.group.toLowerCase()} comeback${muscle.events === 1 ? '' : 's'}` : `No ${muscle.group.toLowerCase()} comebacks on record, so from ${muscle.events} across your whole log`} you lose about ${muscle.factor}× what an average lifter does: ${muscle.standardPct}% becomes ${muscle.lossPct}%.`
              : 'No comebacks in your log yet, so this is the average-lifter curve from the research. Once you train again, the drop you actually see tunes the estimate.'}
          </p>
          {muscle.exercises.length > 0 && (
            <ul className="decay-lifts">
              {muscle.exercises.map((ex) => (
                <li key={ex.key} className="decay-lift">
                  <span className="decay-lift-name">{ex.label}</span>
                  <span className="decay-lift-nums">
                    <span className="decay-lift-last">{formatSet(ex.lastWeight, ex.lastReps, ex.bodyweight)}</span>
                    <span className="decay-lift-arrow" aria-hidden>→</span>
                    <span className="decay-lift-now">
                      {ex.bodyweight ? `~${ex.estimatedReps} reps` : `~${ex.estimatedWeight} × ${ex.lastReps}`}
                    </span>
                    <span className="decay-lift-pct">−{ex.lossPct}%</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Where strength has probably slipped: every muscle past three weeks
 * without a logged workout, with the estimated loss and the lifts it will
 * show up on. Textbook curve, scaled by the lifter's own past comebacks.
 */
function MuscleDecay({ report }: { report: DecayReport }): React.JSX.Element | null {
  const [showHow, setShowHow] = useState(false);
  if (report.decaying.length === 0) return null;
  const { calibration } = report;

  return (
    <section className="dash-card decay-card dash-animate" aria-label="Muscle decay">
      <div className="decay-head">
        <div>
          <p className="ob-card-kicker">Muscle decay</p>
          <h2 className="decay-title">Time off is showing</h2>
        </div>
        <span className="decay-count">
          {report.decaying.length} of {report.decaying.length + report.fresh.length}
        </span>
      </div>
      <p className="decay-intro">
        No logged workout means no workout. After three weeks a muscle starts losing strength; here's the estimate for each one you've left alone, and what to expect when you go back.
      </p>

      <div className="decay-list">
        {report.decaying.map((m) => (
          <MuscleRow key={m.group} muscle={m} />
        ))}
      </div>

      <button type="button" className="decay-how" onClick={() => setShowHow((v) => !v)} aria-expanded={showHow}>
        {calibration.events > 0
          ? `Tuned by ${calibration.events} comeback${calibration.events === 1 ? '' : 's'} in your log (${calibration.factor}× the average lifter)`
          : 'Average-lifter curve; no comebacks in your log yet'}
        <span aria-hidden>{showHow ? ' ▴' : ' ▾'}</span>
      </button>
      {showHow && (
        <div className="decay-howbox">
          <p>
            The average-lifter curve comes from detraining research: strength holds for about two weeks and the drop becomes measurable
            after the third week (Bosquet 2013, a meta-analysis of 103 studies; Mujika &amp; Padilla 2000), a three-week break costs
            about 2–3% (Ogasawara 2013), seven to eight weeks off costs athletes around 14–15%, and pooled losses across studies run
            5–15% (Encarnação 2022). Past three months the evidence thins out, strength is kept better than muscle size, and gains stay
            above where you started, so the curve keeps sliding gently and flattens near 30%. Your own comebacks (a gap of three weeks
            or more between two sessions of the same lift, strength just before versus the first session back) scale that curve. One
            comeback nudges it; a dozen set it.
          </p>
          {calibration.sample.length > 0 && (
            <ul className="decay-sample">
              {calibration.sample.map((e) => (
                <li key={`${e.liftKey}-${e.after}`}>
                  <span>{e.liftLabel}</span>
                  <span>
                    {describeGap(e.gapDays)} off ending {formatDate(e.after)}:{' '}
                    <strong>{e.observedLoss >= 0 ? `−${Math.round(e.observedLoss * 100)}%` : `+${Math.round(-e.observedLoss * 100)}%`}</strong>{' '}
                    <span className="decay-sample-std">(avg lifter −{Math.round(e.standardLoss * 100)}%)</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}

export default MuscleDecay;
