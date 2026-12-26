import { Link, useLocation } from 'react-router-dom';

export function PublicNav() {
  const { pathname } = useLocation();
  const link = (to, label) => (
    <Link to={to} className={pathname === to ? 'active' : ''}>
      {label}
    </Link>
  );
  return (
    <header className="public-nav">
      <div className="public-nav-inner">
        <Link to="/" className="public-brand" aria-label="SchoolSphere home">
          <span className="brand-mark" style={{ background: 'linear-gradient(135deg,#1d4ed8,#0ea5e9)' }}>
            SS
          </span>
          <span className="brand-text">
            <strong>SchoolSphere</strong>
            <small>School Management Platform</small>
          </span>
        </Link>
        <nav className="public-links" aria-label="Public navigation">
          {link('/', 'Home')}
          {link('/register', 'Student registration')}
          {link('/apply/status', 'Application status')}
        </nav>
        <div className="public-nav-actions">
          <Link to="/login" className="btn btn-primary btn-sm">
            Sign in
          </Link>
        </div>
      </div>
    </header>
  );
}

export function PublicFooter() {
  return (
    <footer className="public-footer">
      <div className="public-footer-inner">
        <div>
          <strong>SchoolSphere</strong>
          <p>One secure platform for registrations, records, attendance, results and fees.</p>
        </div>
        <div className="footer-links">
          <Link to="/register">Register a student</Link>
          <Link to="/apply/status">Track an application</Link>
          <Link to="/login">School sign in</Link>
        </div>
      </div>
      <p className="footer-note">Each school&apos;s data is private and isolated. Online registration is open for every school on SchoolSphere.</p>
    </footer>
  );
}
