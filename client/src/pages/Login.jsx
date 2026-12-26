import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../api.js';
import { ErrorBox, Field, useAuth } from '../ui.jsx';

export default function LoginPage() {
  const { user, login } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [email, setEmail] = useState(params.get('email') || '');
  const [password, setPassword] = useState('');
  const [accounts, setAccounts] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api('/public/demo-accounts')
      .then((d) => setAccounts(d.accounts))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (user) navigate(user.role === 'super_admin' ? '/platform' : '/app', { replace: true });
  }, [user]);

  async function submit(e) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await login(email.trim(), password);
      navigate('/app', { replace: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login-page">
      <div className="login-wrap">
        <div className="login-intro">
          <Link to="/" className="public-brand" aria-label="SchoolSphere home">
            <span className="brand-mark" style={{ background: 'linear-gradient(135deg,#1d4ed8,#0ea5e9)' }}>
              SS
            </span>
            <span className="brand-text">
              <strong>SchoolSphere</strong>
              <small>School Management Platform</small>
            </span>
          </Link>
          <h1>Sign in to your school workspace</h1>
          <p>Use the account issued by your school. Administrators, teachers, students and parents each get their own dashboard.</p>
          <ul className="login-points">
            <li>Administrator — enrolment, records, finance, staff</li>
            <li>Teacher — attendance, results, class lists</li>
            <li>Student — results, attendance, fees</li>
            <li>Parent — children&apos;s progress and payments</li>
          </ul>
          <Link to="/" className="back-link">
            ← Back to the public site
          </Link>
        </div>

        <form className="card login-card" onSubmit={submit}>
          <h2>Welcome back</h2>
          <ErrorBox message={error} />
          <Field label="Email address" required>
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="username" />
          </Field>
          <Field label="Password" required>
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="current-password" />
          </Field>
          <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={busy}>
            {busy ? 'Signing in…' : 'Sign in'}
          </button>
          <p className="muted small">
            New student? <Link to="/register">Apply online</Link>
          </p>

          {accounts.length ? (
            <div className="demo-box">
              <strong>HACSS demo accounts</strong>
              <p className="muted small">Click an account to fill in its credentials.</p>
              <div className="demo-list">
                {accounts.map((a) => (
                  <button
                    type="button"
                    key={a.email}
                    className="demo-item"
                    onClick={() => {
                      setEmail(a.email);
                      setPassword(a.password);
                    }}
                  >
                    <span>
                      <strong>{a.role}</strong>
                      <small>{a.email}</small>
                    </span>
                    <span className="demo-use">Use</span>
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </form>
      </div>
    </div>
  );
}
