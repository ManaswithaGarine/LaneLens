import { NavLink } from 'react-router-dom';

const NAV_ITEMS = [
  { to: '/', label: 'Monitoring', end: true },
  { to: '/demo-controls', label: 'Simulator' },
  { to: '/review-queue', label: 'Review Queue', showBadge: true },
];

export default function Navbar({ pendingReviewCount = 0 }) {
  return (
    <header className="topbar">
      <div className="topbar-inner">
        <NavLink to="/" className="wordmark" aria-label="LaneLens home">
          Lane<span>Lens</span>
        </NavLink>

        <nav className="top-tabs" aria-label="Main navigation">
          {NAV_ITEMS.map(({ to, label, end, showBadge }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) => `top-tab${isActive ? ' active' : ''}`}
            >
              <span>{label}</span>
              {showBadge && pendingReviewCount > 0 && (
                <span
                  className="tab-badge tabular-nums"
                  aria-label={`${pendingReviewCount} pending review cases`}
                >
                  {pendingReviewCount}
                </span>
              )}
            </NavLink>
          ))}
        </nav>

        <div className="topbar-right">
          <span className="sim-dot" aria-hidden="true" />
          <span>Simulation mode</span>
        </div>
      </div>
    </header>
  );
}
