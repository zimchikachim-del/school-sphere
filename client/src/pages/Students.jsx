import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import {
  ErrorBox, Field, Loading, Modal, PageHead, Pill, SectionCard, SuccessBox, TableWrap, fmtMoney, statusTone,
} from '../ui.jsx';

const EMPTY = {
  first_name: '', middle_name: '', last_name: '', gender: '', date_of_birth: '', class_id: '', email: '',
  password: '', phone: '', guardian_name: '', guardian_phone: '', guardian_email: '', address: '',
};

export default function Students() {
  const [classes, setClasses] = useState([]);
  const [students, setStudents] = useState([]);
  const [classId, setClassId] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState(null);

  async function load() {
    setLoading(true); setError('');
    try {
      const qs = new URLSearchParams();
      if (classId) qs.set('class_id', classId);
      if (search.trim()) qs.set('search', search.trim());
      const [c, s] = await Promise.all([api('/admin/classes'), api(`/admin/students${qs.toString() ? `?${qs}` : ''}`)]);
      setClasses(c.classes);
      setStudents(s.students);
    } catch (e) { setError(e.message); }
    setLoading(false);
  }
  useEffect(() => { load(); }, [classId]);

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  async function addStudent(e) {
    e.preventDefault();
    setBusy(true); setFormError('');
    try {
      const body = { ...form };
      if (!body.email) delete body.email;
      if (!body.password) delete body.password;
      if (!body.class_id) delete body.class_id;
      const res = await api('/admin/students', { method: 'POST', body });
      setCreated(res);
      setForm(EMPTY);
      load();
    } catch (err) { setFormError(err.message); }
    setBusy(false);
  }

  return (
    <>
      <PageHead
        title="Students"
        subtitle="Student records, admission numbers and fee balances."
        actions={<button type="button" className="btn btn-primary" onClick={() => { setCreated(null); setShowAdd(true); }}>+ Add student</button>}
      />
      <div className="toolbar">
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && load()}
          placeholder="Search name or admission number…"
          aria-label="Search students"
        />
        <select value={classId} onChange={(e) => setClassId(e.target.value)} aria-label="Filter by class">
          <option value="">All classes</option>
          {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <button type="button" className="btn btn-ghost" onClick={load}>Search</button>
      </div>
      <ErrorBox message={error} />
      {loading ? <Loading /> : (
        <SectionCard title={`${students.length} student${students.length === 1 ? '' : 's'}`}>
          {students.length ? (
            <TableWrap>
              <table>
                <thead>
                  <tr>
                    <th>Admission no.</th>
                    <th>Name</th>
                    <th>Class</th>
                    <th>Guardian</th>
                    <th>Portal account</th>
                    <th>Fee balance</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {students.map((s) => (
                    <tr key={s.id}>
                      <td><code>{s.admission_no}</code></td>
                      <td>
                        {s.last_name}, {s.first_name} {s.middle_name || ''}
                        {Number(s.status) !== 1 && s.status !== 'active' ? <Pill tone={statusTone(s.status)}>{s.status}</Pill> : null}
                      </td>
                      <td>{s.class_name || <span className="muted">Unassigned</span>}</td>
                      <td>
                        {s.guardian_name || <span className="muted">—</span>}
                        {s.guardian_phone ? <small className="cell-sub">{s.guardian_phone}</small> : null}
                      </td>
                      <td>{s.account_email || <span className="muted">Not linked</span>}</td>
                      <td className={Number(s.balance) > 0 ? 'money money-due' : 'money'}>{fmtMoney(s.balance)}</td>
                      <td><Link to={`/app/students/${s.id}`} className="btn btn-ghost btn-sm">Open</Link></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          ) : (
            <p className="muted">No students match your filters.</p>
          )}
        </SectionCard>
      )}

      {showAdd ? (
        <Modal title="Add student" onClose={() => setShowAdd(false)} wide>
          {created ? (
            <>
              <SuccessBox message={`Student created · Admission no. ${created.admission_no}`} />
              {created.credentials ? (
                <div className="cred-box">
                  <h4>Student portal sign-in</h4>
                  <p><strong>Email:</strong> {created.credentials.email}</p>
                  <p><strong>Password:</strong> <code>{created.credentials.password}</code></p>
                  <p className="muted small">Share these details with the student or guardian now — the password is only shown once.</p>
                </div>
              ) : <p className="muted">No portal account was created for this student.</p>}
              <div className="form-actions">
                <Link to={`/app/students/${created.student_id}`} className="btn btn-primary">Open student record</Link>
                <button type="button" className="btn btn-ghost" onClick={() => { setCreated(null); }}>Add another</button>
              </div>
            </>
          ) : (
            <form onSubmit={addStudent} className="form-grid">
              <ErrorBox message={formError} />
              <Field label="First name" required><input value={form.first_name} onChange={set('first_name')} required /></Field>
              <Field label="Middle name"><input value={form.middle_name} onChange={set('middle_name')} /></Field>
              <Field label="Surname" required><input value={form.last_name} onChange={set('last_name')} required /></Field>
              <Field label="Gender" required>
                <select value={form.gender} onChange={set('gender')} required>
                  <option value="">Select…</option>
                  <option value="female">Female</option>
                  <option value="male">Male</option>
                </select>
              </Field>
              <Field label="Date of birth" required><input type="date" value={form.date_of_birth} onChange={set('date_of_birth')} required /></Field>
              <Field label="Class">
                <select value={form.class_id} onChange={set('class_id')}>
                  <option value="">Assign later</option>
                  {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </Field>
              <Field label="Student email" hint="Used to sign in to the student portal">
                <input type="email" value={form.email} onChange={set('email')} autoComplete="off" />
              </Field>
              <Field label="Password (optional)" hint="Blank = auto-generate">
                <input type="password" value={form.password} onChange={set('password')} autoComplete="new-password" />
              </Field>
              <Field label="Guardian name"><input value={form.guardian_name} onChange={set('guardian_name')} /></Field>
              <Field label="Guardian phone"><input value={form.guardian_phone} onChange={set('guardian_phone')} /></Field>
              <Field label="Guardian email"><input type="email" value={form.guardian_email} onChange={set('guardian_email')} /></Field>
              <Field label="Home address"><input value={form.address} onChange={set('address')} /></Field>
              <div className="form-actions" style={{ gridColumn: '1 / -1' }}>
                <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Create student'}</button>
                <button type="button" className="btn btn-ghost" onClick={() => setShowAdd(false)}>Cancel</button>
              </div>
            </form>
          )}
        </Modal>
      ) : null}
    </>
  );
}
