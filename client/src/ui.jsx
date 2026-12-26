import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from './api.js';

// ---------- formatting ----------
export const fmtMoney = (n) => `₦${Number(n || 0).toLocaleString('en-NG', { maximumFractionDigits: 0 })}`;
export const fmtDate = (d) => {
  if (!d) return '—';
  const dt = new Date(String(d).length === 10 ? `${d}T00:00:00` : d);
  if (Number.isNaN(dt.getTime())) return String(d);
  return dt.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
};
export const fmtDateTime = (d) => {
  if (!d) return '—';
  const dt = new Date(d);
  if (Number.isNaN(dt.getTime())) return String(d);
  return dt.toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
};
export const ROLE_LABELS = {
  admin: 'Administrator',
  teacher: 'Teacher',
  student: 'Student',
  parent: 'Parent',
  super_admin: 'Platform Admin',
};

// ---------- auth context ----------
const AuthContext = createContext(null);
export function AuthProvider({ children }) {
  const [state, setState] = useState({ loading: true, user: null, school: null, student: null, children: [], unread_notifications: 0 });

  async function refresh() {
    try {
      const me = await api('/auth/me');
      setState({ loading: false, ...me });
    } catch {
      setState({ loading: false, user: null, school: null, student: null, children: [], unread_notifications: 0 });
    }
  }
  useEffect(() => {
    refresh();
  }, []);

  const value = useMemo(
    () => ({
      ...state,
      setUnread: (n) => setState((s) => ({ ...s, unread_notifications: n })),
      login: async (email, password) => {
        await api('/auth/login', { method: 'POST', body: { email, password } });
        await refresh();
      },
      logout: async () => {
        try {
          await api('/auth/logout', { method: 'POST' });
        } catch {}
        setState({ loading: false, user: null, school: null, student: null, children: [], unread_notifications: 0 });
      },
      refresh,
    }),
    [state]
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
export const useAuth = () => useContext(AuthContext);

// ---------- small building blocks ----------
export function Brand({ school, size = 'md' }) {
  const name = school?.name || 'SchoolSphere';
  const color = school?.primary_color || '#1d4ed8';
  return (
    <span className={`brand brand-${size}`}>
      <span className="brand-mark" style={{ background: color }}>
        {(school?.short_name || 'SS').slice(0, 3).toUpperCase()}
      </span>
      <span className="brand-text">
        <strong>{school ? school.short_name : 'SchoolSphere'}</strong>
        <small>{school ? school.name : 'School Management Platform'}</small>
      </span>
    </span>
  );
}

export function Loading({ label = 'Loading…' }) {
  return (
    <div className="loading" role="status">
      <span className="spinner" aria-hidden="true" />
      {label}
    </div>
  );
}

export function ErrorBox({ message }) {
  if (!message) return null;
  return (
    <div className="alert alert-error" role="alert">
      {message}
    </div>
  );
}

export function SuccessBox({ message }) {
  if (!message) return null;
  return (
    <div className="alert alert-success" role="status">
      {message}
    </div>
  );
}

export function Stat({ label, value, hint, accent }) {
  return (
    <div className={`stat${accent ? ' stat-accent' : ''}`}>
      <span className="stat-label">{label}</span>
      <span className="stat-value">{value}</span>
      {hint ? <span className="stat-hint">{hint}</span> : null}
    </div>
  );
}

export function Pill({ tone = 'neutral', children }) {
  return <span className={`pill pill-${tone}`}>{children}</span>;
}

export function statusTone(status) {
  const map = {
    paid: 'success', partial: 'warn', unpaid: 'danger', pending: 'warn', approved: 'success', rejected: 'danger',
    present: 'success', late: 'warn', absent: 'danger', excused: 'info', active: 'success', graduated: 'info', withdrawn: 'danger',
  };
  return map[status] || 'neutral';
}

export function Modal({ title, onClose, children, wide }) {
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal${wide ? ' modal-wide' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head">
          <h3>{title}</h3>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}

export function Field({ label, children, hint, required }) {
  return (
    <label className="field">
      <span className="field-label">
        {label} {required ? <em aria-hidden="true">*</em> : null}
      </span>
      {children}
      {hint ? <span className="field-hint">{hint}</span> : null}
    </label>
  );
}

export function Empty({ title, hint, action }) {
  return (
    <div className="empty">
      <strong>{title}</strong>
      {hint ? <p>{hint}</p> : null}
      {action}
    </div>
  );
}

export function PageHead({ title, subtitle, actions }) {
  return (
    <div className="page-head">
      <div>
        <h1>{title}</h1>
        {subtitle ? <p>{subtitle}</p> : null}
      </div>
      {actions ? <div className="page-actions">{actions}</div> : null}
    </div>
  );
}

export function NoticeLink({ id, title, body, created_at, onRead }) {
  return (
    <li className="notice">
      <div>
        <strong>{title}</strong>
        <p>{body}</p>
        <small>{fmtDateTime(created_at)}</small>
      </div>
      {onRead ? (
        <button type="button" className="link-btn" onClick={onRead}>
          Mark read
        </button>
      ) : null}
    </li>
  );
}

export function BackLink({ to, children }) {
  return (
    <Link to={to} className="back-link">
      ← {children}
    </Link>
  );
}

export function SectionCard({ title, actions, children }) {
  return (
    <section className="card">
      <div className="card-head">
        <h2>{title}</h2>
        {actions ? <div className="card-actions">{actions}</div> : null}
      </div>
      {children}
    </section>
  );
}

export function TableWrap({ children }) {
  return <div className="table-wrap">{children}</div>;
}
