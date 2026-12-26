import { useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import { Brand, ROLE_LABELS, useAuth } from './ui.jsx';

const MENUS = {
  admin: [
    ['/app', 'Dashboard'],
    ['/app/applications', 'Applications'],
    ['/app/students', 'Students'],
    ['/app/academics', 'Classes & subjects'],
    ['/app/staff', 'Teachers'],
    ['/app/attendance', 'Attendance'],
    ['/app/results', 'Results'],
    ['/app/fees', 'Fees'],
    ['/app/announcements', 'Announcements'],
    ['/app/notifications', 'Notifications'],
    ['/app/profile', 'My profile'],
  ],
  teacher: [
    ['/app', 'Dashboard'],
    ['/app/attendance', 'Attendance'],
    ['/app/results', 'Results'],
    ['/app/announcements', 'Announcements'],
    ['/app/notifications', 'Notifications'],
    ['/app/profile', 'My profile'],
  ],
  student: [
    ['/app', 'Dashboard'],
    ['/app/records', 'My records'],
    ['/app/announcements', 'Announcements'],
    ['/app/notifications', 'Notifications'],
    ['/app/profile', 'My profile'],
  ],
  parent: [
    ['/app', 'Dashboard'],
    ['/app/children', 'My children'],
    ['/app/announcements', 'Announcements'],
    ['/app/notifications', 'Notifications'],
    ['/app/profile', 'My profile'],
  ],
  super_admin: [
    ['/platform', 'Schools'],
    ['/app/profile', 'My profile'],
  ],
};

export default function AppShell() {
  const { user, school, logout, unread_notifications } = useAuth();
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  if (!user) return null;
  const menu = MENUS[user.role] || MENUS.student;
  const homeLink = user.role === 'super_admin' ? '/platform' : '/app';

  async function doLogout() {
    await logout();
    navigate('/login', { replace: true });
  }

  return (
    <div className="shell">
      <aside className={`sidebar${open ? ' sidebar-open' : ''}`}>
        <Link to={homeLink} className="sidebar-brand" onClick={() => setOpen(false)}>
          <Brand school={school} />
        </Link>
        <div className="sidebar-role">
          <span className="pill pill-info">{ROLE_LABELS[user.role] || user.role}</span>
          <strong>{user.full_name}</strong>
          <small>{user.email}</small>
        </div>
        <nav className="sidebar-nav" aria-label="Dashboard navigation">
          {menu.map(([to, label]) => (
            <NavLink
              key={to}
              to={to}
              end={to === '/app' || to === '/platform'}
              onClick={() => setOpen(false)}
              className={({ isActive }) => (isActive ? 'active' : '')}
            >
              <span>{label}</span>
              {to.endsWith('notifications') && unread_notifications > 0 ? <span className="badge">{unread_notifications}</span> : null}
            </NavLink>
          ))}
        </nav>
        <button type="button" className="btn btn-ghost btn-sm sidebar-logout" onClick={doLogout}>
          Sign out
        </button>
      </aside>

      {open ? <button type="button" className="sidebar-scrim" aria-label="Close menu" onClick={() => setOpen(false)} /> : null}

      <div className="main">
        <header className="topbar">
          <button type="button" className="icon-btn topbar-menu" onClick={() => setOpen((v) => !v)} aria-label="Toggle menu">
            ☰
          </button>
          <div className="topbar-title">
            <strong>{school ? school.name : 'SchoolSphere'}</strong>
            {school?.motto ? <small>{school.motto}</small> : null}
          </div>
          <div className="topbar-actions">
            <Link to="/app/notifications" className="icon-btn" aria-label="Notifications">
              🔔{unread_notifications > 0 ? <span className="badge badge-dot">{unread_notifications}</span> : null}
            </Link>
          </div>
        </header>
        <main className="content">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
