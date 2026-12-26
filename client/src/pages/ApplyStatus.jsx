import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../api.js';
import { ErrorBox, Field, Pill, fmtDateTime, statusTone } from '../ui.jsx';
import { PublicNav, PublicFooter } from '../PublicLayout.jsx';

export default function ApplyStatus() {
  const [params] = useSearchParams();
  const [schools, setSchools] = useState([]);
  const [slug, setSlug] = useState(params.get('school') || '');
  const [applicationNo, setApplicationNo] = useState(params.get('ref') || '');
  const [contact, setContact] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);

  useEffect(() => {
    api('/public/schools')
      .then((d) => {
        setSchools(d.schools);
        if (!slug && d.schools[0]) setSlug(d.schools[0].slug);
      })
      .catch((e) => setError(e.message));
  }, []);

  async function submit(e) {
    e.preventDefault();
    setError('');
    setResult(null);
    setLoading(true);
    try {
      const data = await api(`/public/schools/${slug}/applications/${encodeURIComponent(applicationNo.trim())}?contact=${encodeURIComponent(contact.trim())}`);
      setResult(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="public-page">
      <PublicNav />
      <div className="form-page">
        <div className="form-head">
          <span className="eyebrow">Application tracking</span>
          <h1>Track a registration application</h1>
          <p>Enter the application reference number and the student or guardian email/phone used on the form.</p>
        </div>
        <form className="card form-card" onSubmit={submit}>
          <ErrorBox message={error} />
          <div className="grid grid-2">
            <Field label="School" required>
              <select value={slug} onChange={(e) => setSlug(e.target.value)} required>
                {schools.map((s) => (
                  <option key={s.slug} value={s.slug}>
                    {s.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Application reference" required>
              <input value={applicationNo} onChange={(e) => setApplicationNo(e.target.value)} placeholder="e.g. HACSS-2026-0003" required />
            </Field>
          </div>
          <Field label="Student or guardian email / phone" required>
            <input value={contact} onChange={(e) => setContact(e.target.value)} required />
          </Field>
          <div className="form-foot">
            <button type="submit" className="btn btn-primary" disabled={loading}>
              {loading ? 'Checking…' : 'Check status'}
            </button>
          </div>
        </form>

        {result ? (
          <div className="card status-card">
            <div className="status-card-head">
              <div>
                <h2>{result.student_name}</h2>
                <p className="muted">
                  {result.class_applying} · {result.application_no}
                </p>
              </div>
              <Pill tone={statusTone(result.status)}>{result.status.toUpperCase()}</Pill>
            </div>
            <p>
              Submitted {fmtDateTime(result.submitted_at)}
              {result.reviewed_at ? ` · reviewed ${fmtDateTime(result.reviewed_at)}` : ''}
            </p>
            {result.status === 'pending' ? <p className="muted">The admissions office is still reviewing this application.</p> : null}
            {result.status === 'approved' ? (
              <p className="muted">Admission approved. Sign in with the student email and the password provided by the school.</p>
            ) : null}
            {result.status === 'rejected' ? <p className="muted">This application was not successful. Please contact the school for details.</p> : null}
          </div>
        ) : null}
      </div>
      <PublicFooter />
    </div>
  );
}
