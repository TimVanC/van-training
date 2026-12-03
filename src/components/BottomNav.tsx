import { useLocation, useNavigate } from 'react-router-dom';

/** Pages grouped under the "Progress" tab (see ProgressTabs). */
const PROGRESS_PATHS = ['/analytics', '/muscles', '/peak', '/readiness'];

const IconHome = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
    <polyline points="9 22 9 12 15 12 15 22" />
  </svg>
);

const IconMoon = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
  </svg>
);

const IconPlus = () => (
  <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <line x1="12" y1="5" x2="12" y2="19" />
    <line x1="5" y1="12" x2="19" y2="12" />
  </svg>
);

const IconChart = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <line x1="18" y1="20" x2="18" y2="10" />
    <line x1="12" y1="20" x2="12" y2="4" />
    <line x1="6" y1="20" x2="6" y2="14" />
  </svg>
);

const IconGear = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z" />
  </svg>
);

function BottomNav(): React.JSX.Element {
  const navigate = useNavigate();
  const location = useLocation();
  const isActive = (path: string) => location.pathname === path;

  return (
    <nav className="bottom-nav" aria-label="Main navigation">
      <button
        type="button"
        className={`bottom-nav-item ${isActive('/') ? 'bottom-nav-item--active' : ''}`}
        onClick={() => navigate('/')}
        aria-label="Home"
      >
        <IconHome />
        <span>Home</span>
      </button>
      <button
        type="button"
        className={`bottom-nav-item ${isActive('/sleep') ? 'bottom-nav-item--active' : ''}`}
        onClick={() => navigate('/sleep')}
        aria-label="Sleep"
      >
        <IconMoon />
        <span>Sleep</span>
      </button>
      <button
        type="button"
        className="bottom-nav-log"
        onClick={() => navigate('/lift')}
        aria-label="Log a workout"
      >
        <IconPlus />
      </button>
      <button
        type="button"
        className={`bottom-nav-item ${PROGRESS_PATHS.includes(location.pathname) ? 'bottom-nav-item--active' : ''}`}
        onClick={() => navigate('/analytics')}
        aria-label="Progress"
      >
        <IconChart />
        <span>Progress</span>
      </button>
      <button
        type="button"
        className={`bottom-nav-item ${location.pathname.startsWith('/settings') ? 'bottom-nav-item--active' : ''}`}
        onClick={() => navigate('/settings')}
        aria-label="Settings"
      >
        <IconGear />
        <span>Settings</span>
      </button>
    </nav>
  );
}

export default BottomNav;
