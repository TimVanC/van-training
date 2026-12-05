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
          {calibrated && <span className="decay-pct-note">typical {muscle.standardPct}%</span>}
        </span>
      </button>
      {open && (
        <div className="decay-detail">
          <p className="decay-detail-note">
            {muscle.events > 0
              ? `${muscle.eventsScope === 'muscle' ? `From ${muscle.events} ${muscle.group.toLowerCase()} comeback${muscle.events === 1 ? '' : 's'}` : `No ${muscle.group.toLowerCase()} comebacks on record, so from ${muscle.events} across your whole log`} you lose about ${muscle.factor}× what a typical lifter does: ${muscle.standardPct}% becomes ${muscle.lossPct}%.`
              : 'No comebacks in your log yet, so this is the typical-lifter curve from the research. Once you train again, the drop you actually see takes over the estimate.'}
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
 * Where strength has probably slipped: every muscle past four weeks
 * without a logged workout, with the estimated loss and the lifts it will
 * show up on. Typical-lifter curve, scaled by the lifter's own past comebacks.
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
        No logged workout means no workout. After about four weeks a muscle starts losing strength; here's the estimate for each one you've left alone, and what to expect when you go back.
      </p>

      <div className="decay-list">
        {report.decaying.map((m) => (
          <MuscleRow key={m.group} muscle={m} />
        ))}
      </div>

      <button type="button" className="decay-how" onClick={() => setShowHow((v) => !v)} aria-expanded={showHow}>
        {calibration.events > 0
          ? `Based on ${calibration.events} comeback${calibration.events === 1 ? '' : 's'} in your log (${calibration.factor}× a typical lifter)`
          : 'Typical-lifter curve; no comebacks in your log yet'}
        <span aria-hidden>{showHow ? ' ▴' : ' ▾'}</span>
      </button>
      {showHow && (
        <div className="decay-howbox">
          <p>
            "Typical" means the detraining research, not your own average. Across everyone studied, strength holds for two to three weeks
            and the drop becomes measurable after the third (Bosquet 2013, a meta-analysis of 103 studies); seven to eight weeks off costs
            athletes around 14–15%, and pooled losses run 5–15% (Encarnação 2022). People who lift heavy hold on longer: no measurable loss
            at two weeks (Hortobágyi 1993; Hwang 2017) and none over six weeks in trained men (Kraemer 2002), with power fading first.
            The curve sits between the two: nothing for four weeks, about 6% at six weeks, then a gentle slide that flattens near 25%,
            since strength is kept better than size and gains stay above where you started. Your own comebacks (a gap of four weeks or
            more between two sessions of the same lift, strength just before versus the first session back) outweigh that curve: one
            comeback counts as much as the whole curve, and a handful replace it.
          </p>
          {calibration.sample.length > 0 && (
            <ul className="decay-sample">
              {calibration.sample.map((e) => (
                <li key={`${e.liftKey}-${e.after}`}>
                  <span>{e.liftLabel}</span>
                  <span>
                    {describeGap(e.gapDays)} off ending {formatDate(e.after)}:{' '}
                    <strong>{e.observedLoss >= 0 ? `−${Math.round(e.observedLoss * 100)}%` : `+${Math.round(-e.observedLoss * 100)}%`}</strong>{' '}
                    <span className="decay-sample-std">(typical −{Math.round(e.standardLoss * 100)}%)</span>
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
