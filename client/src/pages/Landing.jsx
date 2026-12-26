import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { Loading, ErrorBox } from '../ui.jsx';
import { PublicNav, PublicFooter } from '../PublicLayout.jsx';

const FEATURES = [
  {
    title: 'Online student registration',
    body: 'Parents and guardians submit an application online. School administrators review and approve it into a full student record in one step.',
  },
  {
    title: 'Four role-based dashboards',
    body: 'Administrators, teachers, students and parents each get a focused workspace with the tools and records they need.',
  },
  {
    title: 'Attendance & examination results',
    body: 'Teachers mark daily attendance and enter scores by class and subject. Students and parents see results with grades and positions.',
  },
  {
    title: 'School fees at a glance',
    body: 'Create invoices for a student or a whole class, record payments, and track billed, collected and outstanding balances.',
  },
  {
    title: 'Notifications for everyone',
    body: 'Announcements and activity alerts reach the right audience — staff, students or parents — inside their dashboard.',
  },
  {
    title: 'Private data per school',
    body: 'Every school is an isolated workspace: its records, staff and finances are only visible to its own users.',
  },
];

export default function Landing() {
  const [data, setData] = useState({ loading: true, schools: [], accounts: [], error: '' });

  useEffect(() => {
    let active = true;
    Promise.all([api('/public/schools'), api('/public/demo-accounts')])
      .then(([s, a]) => active && setData({ loading: false, schools: s.schools, accounts: a.accounts, error: '' }))
      .catch((e) => active && setData({ loading: false, schools: [], accounts: [], error: e.message }));
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="public-page">
      <PublicNav />
      <main>
        <section className="hero">
          <div className="hero-inner">
            <div className="hero-copy">
              <span className="eyebrow">School management made simple</span>
              <h1>
                One platform for your whole school <span className="accent">from enrolment to graduation.</span>
              </h1>
              <p>
                SchoolSphere gives every school its own secure workspace: online student registration, admin, teacher, student and parent
                dashboards, attendance, examination results, fees and notifications — all in one modern, mobile-friendly place.
              </p>
              <div className="hero-actions">
                <Link to="/register" className="btn btn-primary btn-lg">
                  Register a student online
                </Link>
                <Link to="/login" className="btn btn-ghost btn-lg">
                  Sign in to your dashboard
                </Link>
              </div>
              <ul className="hero-points">
                <li>✓ Works on phones, tablets and desktops</li>
                <li>✓ Separate private data for every school</li>
                <li>✓ Built for Holy Angels Comprehensive Secondary School (HACSS)</li>
              </ul>
            </div>
            <div className="hero-panel" aria-hidden="true">
              <div className="mock-card">
                <div className="mock-dots">
                  <span />
                  <span />
                  <span />
                </div>
                <h4>Today at HACSS</h4>
                <div className="mock-row">
                  <span>Attendance marked</span>
                  <strong>94%</strong>
                </div>
                <div className="mock-bar">
                  <span style={{ width: '94%' }} />
                </div>
                <div className="mock-row">
                  <span>Fees collected this term</span>
                  <strong>₦1.94M</strong>
                </div>
                <div className="mock-bar">
                  <span style={{ width: '76%' }} />
                </div>
                <div className="mock-row">
                  <span>Applications awaiting review</span>
                  <strong>2</strong>
                </div>
                <div className="mock-tags">
                  <span>Admin</span>
                  <span>Teacher</span>
                  <span>Student</span>
                  <span>Parent</span>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className="section" id="schools">
          <div className="section-head">
            <span className="eyebrow">Schools on SchoolSphere</span>
            <h2>Find your school and register online</h2>
            <p>Each school has its own portal, classes and private records. Choose a school to begin an application.</p>
          </div>
          {data.error ? <ErrorBox message={data.error} /> : null}
          {data.loading ? (
            <Loading label="Loading schools…" />
          ) : (
            <div className="school-grid">
              {data.schools.map((s) => (
                <article key={s.id} className="school-card">
                  <div className="school-card-top">
                    <span className="brand-mark brand-mark-lg" style={{ background: s.primary_color || '#1d4ed8' }}>
                      {(s.short_name || 'SS').slice(0, 3).toUpperCase()}
                    </span>
                    <div>
                      <h3>{s.name}</h3>
                      <p className="muted">{s.motto || 'Excellence in learning'}</p>
                    </div>
                  </div>
                  <dl className="school-stats">
                    <div>
                      <dt>Students</dt>
                      <dd>{s.students}</dd>
                    </div>
                    <div>
                      <dt>Teachers</dt>
                      <dd>{s.teachers}</dd>
                    </div>
                    <div>
                      <dt>Classes</dt>
                      <dd>{s.classes}</dd>
                    </div>
                  </dl>
                  {s.address ? <p className="school-address">📍 {s.address}</p> : null}
                  <div className="school-card-actions">
                    <Link to={`/register?school=${s.slug}`} className="btn btn-primary btn-sm">
                      Register a student
                    </Link>
                    <Link to={`/apply/status?school=${s.slug}`} className="btn btn-ghost btn-sm">
                      Track application
                    </Link>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>

        <section className="section section-alt" id="features">
          <div className="section-head">
            <span className="eyebrow">Everything a school office needs</span>
            <h2>Built around how schools actually work</h2>
          </div>
          <div className="feature-grid">
            {FEATURES.map((f) => (
              <article key={f.title} className="feature-card">
                <h3>{f.title}</h3>
                <p>{f.body}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="section" id="demo">
          <div className="section-head">
            <span className="eyebrow">Try it right now</span>
            <h2>Explore the HACSS demo workspace</h2>
            <p>Five ready-made accounts show every dashboard in action. Passwords can be changed after signing in.</p>
          </div>
          {data.accounts.length ? (
            <div className="demo-grid">
              {data.accounts.map((a) => (
                <article key={a.email} className="demo-card">
                  <span className="pill pill-info">{a.role}</span>
                  <h3>{a.name}</h3>
                  <p className="mono">{a.email}</p>
                  <p className="mono muted">{a.password}</p>
                  <Link to={`/login?email=${encodeURIComponent(a.email)}`} className="btn btn-ghost btn-sm">
                    Sign in as {a.role}
                  </Link>
                </article>
              ))}
            </div>
          ) : (
            <p className="muted">Demo accounts have been hidden on this deployment.</p>
          )}
        </section>
      </main>
      <PublicFooter />
    </div>
  );
}
