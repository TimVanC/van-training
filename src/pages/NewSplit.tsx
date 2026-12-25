import { useLocation, useNavigate } from 'react-router-dom';
import { useCoachEnabled } from '../hooks/useCoachEnabled';
import { withNext } from '../lib/connectedApps';

function IconChevronLeft(): React.JSX.Element {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <polyline points="15 18 9 12 15 6" />
    </svg>
  );
}

function IconChevronRight(): React.JSX.Element {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <polyline points="9 18 15 12 9 6" />
    </svg>
  );
}

const IconScan = () => (
  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2" />
    <circle cx="12" cy="12" r="3.2" />
    <path d="M7.5 9.5 9 8h6l1.5 1.5" />
  </svg>
);

const IconCoach = () => (
  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M4 5h16v10H9l-5 4z" />
    <path d="M8 9h8M8 12h5" />
  </svg>
);

const IconManual = () => (
  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M4 20h4l10.5-10.5a2.1 2.1 0 0 0-3-3L5 17z" />
    <path d="M13.5 6.5l3 3" />
  </svg>
);

/**
 * Three doors into a new split. Each ends on the same editor, so the choice
 * is only about where the exercises come from: something to scan, a chat
 * with the coach, or typing it in. Only the lifter's own splits are touched.
 */
function NewSplit(): React.JSX.Element {
  const navigate = useNavigate();
  const { search } = useLocation();
  const coachEnabled = useCoachEnabled();

  return (
    <div className="page selection-page">
      <div className="selection-header">
        <button type="button" className="selection-back" onClick={() => navigate(-1)} aria-label="Back">
          <IconChevronLeft />
        </button>
        <div className="selection-heading">
          <p className="selection-kicker">Add a split</p>
          <h1 className="selection-title">How do you want to start?</h1>
        </div>
      </div>

      <div className="selection-list">
        {coachEnabled && (
          <>
            <button type="button" className="door dash-animate" onClick={() => navigate(withNext('/onboarding?mode=scan', search))}>
              <span className="door-icon door-icon--scan">
                <IconScan />
              </span>
              <span className="door-body">
                <span className="door-name">Scan it in</span>
                <span className="door-sub">A photo of your notebook, a screenshot of your notes, a PDF or spreadsheet, or just say it. Coach Van reads it and sets it up as you run it.</span>
              </span>
              <span className="day-card-go" aria-hidden>
                <IconChevronRight />
              </span>
            </button>
            <button type="button" className="door dash-animate" style={{ animationDelay: '55ms' }} onClick={() => navigate(withNext('/onboarding?mode=coach', search))}>
              <span className="door-icon door-icon--coach">
                <IconCoach />
              </span>
              <span className="door-body">
                <span className="door-name">Build it with Coach Van</span>
                <span className="door-sub">Tell him your goal, schedule and equipment and he'll put a split together around you.</span>
              </span>
              <span className="day-card-go" aria-hidden>
                <IconChevronRight />
              </span>
            </button>
          </>
        )}
        <button type="button" className="door dash-animate" style={{ animationDelay: '110ms' }} onClick={() => navigate(withNext('/splits/new/manual', search))}>
          <span className="door-icon door-icon--manual">
            <IconManual />
          </span>
          <span className="door-body">
            <span className="door-name">Build it myself</span>
            <span className="door-sub">Add your days and exercises by hand, with search over every exercise in Van Training.{coachEnabled ? ' Hand it to Coach Van any time.' : ''}</span>
          </span>
          <span className="day-card-go" aria-hidden>
            <IconChevronRight />
          </span>
        </button>
      </div>

      <p className="selection-hint">
        Whatever you make here is yours alone; your training partners' splits don't change. You pick how the split progresses before you save, and you can edit any of it later.
      </p>
    </div>
  );
}

export default NewSplit;
