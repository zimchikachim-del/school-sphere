import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api.js';
import { Field, ErrorBox, Loading } from '../ui.jsx';
import { PublicNav, PublicFooter } from '../PublicLayout.jsx';

const EMPTY = {
  first_name: '',
  middle_name: '',
  last_name: '',
  gender: '',
  date_of_birth: '',
  phone: '',
  email: '',
  address: '',
  previous_school: '',
  guardian_name: '',
  guardian_phone: '',
  guardian_email: '',
  guardian_relationship: 'Parent',
  notes: '',
};

export default function Register() {
  const [params, setParams] = useSearchParams();
  const [loading, setLoading] = useState(true);
  const [schools, setSchools] = useState([]);
  const [classes, setClasses] = useState([]);
  const [school, setSchool] = useState(null);
  const [form, setForm] = useState(EMPTY);
  const [classId, setClassId] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);

  const slugParam = params.get('school') || '';

  useEffect(() => {
    let active = true;
    api('/public/schools')
      .then((d) => {
        if (!active) return;
        setSchools(d.schools);
        const chosen = d.schools.find((s) => s.slug === slugParam) || d.schools[0] || null;
        if (chosen) {
          setSchool(chosen);
          if (chosen.slug !== slugParam) setParams({ school: chosen.slug }, { replace: true });
        } else {
          setLoading(false);
        }
      })
      .catch((e) => active && (setError(e.message), setLoading(false)));
    return () => {
      active = false;
    };
  }, [slugParam]);

  useEffect(() => {
    if (!school) return;
    let active = true;
    setClassId('');
    api(`/public/schools/${school.slug}`)
      .then((d) => active && setClasses(d.classes))
      .catch((e) => setError(e.message))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [school?.id]);

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  async function submit(e) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const payload = { ...form, class_id: classId };
      const res = await api(`/public/schools/${school.slug}/applications`, { method: 'POST', body: payload });
      setResult({ ...res, schoolSlug: school.slug, schoolName: school.name });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return (
      <div className="public-page">
        <PublicNav />
        <div className="form-page">
          <Loading label="Loading registration form…" />
        </div>
        <PublicFooter />
      </div>
    );
  }

  if (result) {
    return (
      <div className="public-page">
        <PublicNav />
        <div className="form-page">
          <div className="card success-card">
            <span className="success-check" aria-hidden="true">
              ✓
            </span>
            <h1>Application received</h1>
            <p>
              Thank you — the application for <strong>{form.first_name} {form.last_name}</strong> has been submitted to{' '}
              <strong>{result.schoolName}</strong>.
            </p>
            <div className="ref-box">
              <span>Your application reference number</span>
              <strong>{result.application_no}</strong>
            </div>
            <p className="muted">
              Keep this reference safe. You can track the status with it at any time. When the school approves the application, login
              details will be sent to <strong>{form.email}</strong>.
            </p>
            <div className="hero-actions">
              <Link to={`/apply/status?school=${result.schoolSlug}&ref=${encodeURIComponent(result.application_no)}`} className="btn btn-primary">
                Track this application
              </Link>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => {
                  setResult(null);
                  setForm(EMPTY);
                  setClassId('');
                  setParams({ school: result.schoolSlug }, { replace: true });
                }}
              >
                Register another student
              </button>
            </div>
          </div>
        </div>
        <PublicFooter />
      </div>
    );
  }

  return (
    <div className="public-page">
      <PublicNav />
      <div className="form-page">
        <div className="form-head">
          <span className="eyebrow">Online student registration</span>
          <h1>Register a student online</h1>
          <p>
            Complete the form below to apply for admission. The school&apos;s admissions office will review your application and contact you
            using the details you provide.
          </p>
        </div>

        {!school ? (
          <ErrorBox message="No schools are currently accepting applications online." />
        ) : (
          <form className="card form-card" onSubmit={submit}>
            <ErrorBox message={error} />

            <fieldset>
              <legend>School & class</legend>
              <div className="grid grid-2">
                <Field label="School" required>
                  <select value={school.slug} onChange={(e) => setParams({ school: e.target.value })}>
                    {schools.map((s) => (
                      <option key={s.slug} value={s.slug}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Class applying for" required>
                  <select value={classId} onChange={(e) => setClassId(e.target.value)} required>
                    <option value="">Select a class…</option>
                    {classes.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
            </fieldset>

            <fieldset>
              <legend>Student details</legend>
              <div className="grid grid-3">
                <Field label="First name" required>
                  <input value={form.first_name} onChange={set('first_name')} required autoComplete="off" />
                </Field>
                <Field label="Middle name">
                  <input value={form.middle_name} onChange={set('middle_name')} />
                </Field>
                <Field label="Surname" required>
                  <input value={form.last_name} onChange={set('last_name')} required />
                </Field>
                <Field label="Gender" required>
                  <select value={form.gender} onChange={set('gender')} required>
                    <option value="">Select…</option>
                    <option value="Female">Female</option>
                    <option value="Male">Male</option>
                  </select>
                </Field>
                <Field label="Date of birth" required>
                  <input type="date" value={form.date_of_birth} onChange={set('date_of_birth')} required />
                </Field>
                <Field label="Previous school">
                  <input value={form.previous_school} onChange={set('previous_school')} />
                </Field>
              </div>
            </fieldset>

            <fieldset>
              <legend>Student contact</legend>
              <div className="grid grid-2">
                <Field label="Student email" required hint="Used to sign in to the student dashboard once admitted.">
                  <input type="email" value={form.email} onChange={set('email')} required autoComplete="off" />
                </Field>
                <Field label="Phone number">
                  <input value={form.phone} onChange={set('phone')} placeholder="e.g. 0803 000 0000" />
                </Field>
                <Field label="Home address">
                  <input value={form.address} onChange={set('address')} />
                </Field>
              </div>
            </fieldset>

            <fieldset>
              <legend>Parent / guardian details</legend>
              <div className="grid grid-2">
                <Field label="Full name" required>
                  <input value={form.guardian_name} onChange={set('guardian_name')} required />
                </Field>
                <Field label="Relationship">
                  <select value={form.guardian_relationship} onChange={set('guardian_relationship')}>
                    <option>Parent</option>
                    <option>Father</option>
                    <option>Mother</option>
                    <option>Guardian</option>
                    <option>Sponsor</option>
                  </select>
                </Field>
                <Field label="Phone number" required>
                  <input value={form.guardian_phone} onChange={set('guardian_phone')} required />
                </Field>
                <Field label="Email address" hint="The school can create a parent account with this email.">
                  <input type="email" value={form.guardian_email} onChange={set('guardian_email')} />
                </Field>
                <Field label="Notes for the school">
                  <textarea rows="2" value={form.notes} onChange={set('notes')} />
                </Field>
              </div>
            </fieldset>

            <div className="form-foot">
              <button type="submit" className="btn btn-primary btn-lg" disabled={busy}>
                {busy ? 'Submitting application…' : 'Submit application'}
              </button>
              <Link to="/" className="btn btn-ghost">
                Cancel
              </Link>
            </div>
          </form>
        )}
      </div>
      <PublicFooter />
    </div>
  );
}
