import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { ErrorBox, Field, Loading, Modal, PageHead, Pill, SectionCard, SuccessBox, TableWrap, fmtDate } from '../ui.jsx';

export default function Staff() {
  const [teachers, setTeachers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showAdd, setShowAdd] = useState(false);
  const [f, setF] = useState({ full_name: '', email: '', phone: '', password: '' });
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);
  const [creds, setCreds] = useState(null);

  async function load() {
    setLoading(true); setError('');
    try {
      const d = await api('/admin/teachers');
      setTeachers(d.teachers);
    } catch (e) { setError(e.message); }
    setLoading(false);
  }
  useEffect(() => { load(); }, []);

  async function addTeacher(e) {
    e.preventDefault();
    setBusy(true); setFormError('');
    try {
      const body = { ...f };
      if (!body.password) delete body.password;
      const res = await api('/admin/teachers', { method: 'POST', body });
      setCreds(res.credentials);
      setF({ full_name: '', email: '', phone: '', password: '' });
      load();
    } catch (err) { setFormError(err.message); }
    setBusy(false);
  }

  async function toggleActive(t) {
    setError('');
    try {
      await api(`/admin/teachers/${t.id}`, { method: 'PUT', body: { full_name: t.full_name, phone: t.phone, is_active: !Number(t.is_active) } });
      load();
    } catch (e) { setError(e.message); }
  }

  return (
    <>
      <PageHead
        title="Teachers"
        subtitle="Create teacher accounts and control portal access."
        actions={<button type="button" className="btn btn-primary" onClick={() => { setCreds(null); setShowAdd(true); }}>+ Add teacher</button>}
      />
      <ErrorBox message={error} />
      {loading ? <Loading /> : (
        <SectionCard title={`${teachers.length} teacher${teachers.length === 1 ? '' : 's'}`}>
          {teachers.length ? (
            <TableWrap>
              <table>
                <thead><tr><th>Name</th><th>Email</th><th>Phone</th><th>Assignments</th><th>Joined</th><th>Status</th><th /></tr></thead>
                <tbody>
                  {teachers.map((t) => (
                    <tr key={t.id}>
                      <td>{t.full_name}</td>
                      <td>{t.email}</td>
                      <td>{t.phone || '—'}</td>
                      <td>{t.assignments}</td>
                      <td>{fmtDate(t.created_at)}</td>
                      <td><Pill tone={Number(t.is_active) ? 'success' : 'danger'}>{Number(t.is_active) ? 'active' : 'disabled'}</Pill></td>
                      <td><button type="button" className="btn btn-ghost btn-sm" onClick={() => toggleActive(t)}>{Number(t.is_active) ? 'Disable' : 'Enable'}</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          ) : <p className="muted">No teachers yet. Add your first teacher to get started.</p>}
        </SectionCard>
      )}

      {showAdd ? (
        <Modal title="Add teacher" onClose={() => setShowAdd(false)}>
          {creds ? (
            <>
              <SuccessBox message="Teacher account created." />
              <div className="cred-box">
                <h4>Teacher sign-in details</h4>
                <p><strong>Email:</strong> {creds.email}</p>
                <p><strong>Password:</strong> <code>{creds.password}</code></p>
                <p className="muted small">Copy the password now — it is only shown once.</p>
              </div>
              <div className="form-actions">
                <button type="button" className="btn btn-primary" onClick={() => { setCreds(null); }}>Add another</button>
                <button type="button" className="btn btn-ghost" onClick={() => setShowAdd(false)}>Close</button>
              </div>
            </>
          ) : (
            <form onSubmit={addTeacher} className="form-grid">
              <ErrorBox message={formError} />
              <Field label="Full name" required><input value={f.full_name} onChange={(e) => setF({ ...f, full_name: e.target.value })} required /></Field>
              <Field label="Email (sign-in)" required><input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} required /></Field>
              <Field label="Phone"><input value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
              <Field label="Password (optional)" hint="Blank = auto-generate"><input type="password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} autoComplete="new-password" /></Field>
              <div className="form-actions" style={{ gridColumn: '1 / -1' }}>
                <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Creating…' : 'Create teacher account'}</button>
                <button type="button" className="btn btn-ghost" onClick={() => setShowAdd(false)}>Cancel</button>
              </div>
            </form>
          )}
        </Modal>
      ) : null}
    </>
  );
}
