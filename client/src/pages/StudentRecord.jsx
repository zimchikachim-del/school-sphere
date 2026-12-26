import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api.js';
import {
  BackLink, ErrorBox, Field, Loading, Modal, PageHead, Pill, SectionCard, SuccessBox, TableWrap, fmtDate, fmtMoney, statusTone,
} from '../ui.jsx';

export default function StudentRecord() {
  const { id } = useParams();
  const [snap, setSnap] = useState(null);
  const [classes, setClasses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(false);
  const [linking, setLinking] = useState(false);

  async function load() {
    setLoading(true); setError('');
    try {
      const [s, c] = await Promise.all([api(`/admin/students/${id}`), api('/admin/classes')]);
      setSnap(s);
      setClasses(c.classes);
    } catch (e) { setError(e.message); }
    setLoading(false);
  }
  useEffect(() => { load(); }, [id]);

  if (loading) return <Loading />;
  if (error) return <><BackLink to="/app/students">All students</BackLink><ErrorBox message={error} /></>;
  if (!snap) return null;

  const p = snap.profile;
  const att = snap.attendance.summary;
  const fees = snap.fees;

  return (
    <>
      <BackLink to="/app/students">All students</BackLink>
      <PageHead
        title={`${p.first_name} ${p.middle_name || ''} ${p.last_name}`}
        subtitle={`${p.admission_no} · ${p.class_name || 'Unassigned'} · ${p.gender}`}
        actions={(
          <>
            <button type="button" className="btn btn-ghost" onClick={() => setEditing(true)}>Edit details</button>
            <button type="button" className="btn btn-primary" onClick={() => setLinking(true)}>Link parent</button>
          </>
        )}
      />

      <div className="grid-2">
        <SectionCard title="Student profile">
          <dl className="kv">
            <dt>Admission number</dt><dd><code>{p.admission_no}</code></dd>
            <dt>Class</dt><dd>{p.class_name || 'Unassigned'}</dd>
            <dt>Date of birth</dt><dd>{fmtDate(p.date_of_birth)}</dd>
            <dt>Status</dt><dd><Pill tone={statusTone(p.status)}>{p.status}</Pill></dd>
            <dt>Portal email</dt><dd>{p.account_email || 'Not linked'}</dd>
            <dt>Phone</dt><dd>{p.phone || '—'}</dd>
            <dt>Address</dt><dd>{p.address || '—'}</dd>
            <dt>Guardian</dt><dd>{p.guardian_name || '—'}{p.guardian_phone ? ` · ${p.guardian_phone}` : ''}</dd>
   </dl>
        </SectionCard>

        <SectionCard title="Attendance">
          <div className="stat-row">
            <div className="stat"><span className="stat-label">Rate</span><span className="stat-value">{att.rate == null ? '—' : `${att.rate}%`}</span></div>
            <div className="stat"><span className="stat-label">Present</span><span className="stat-value">{att.present}</span></div>
            <div className="stat"><span className="stat-label">Absent</span><span className="stat-value">{att.absent}</span></div>
            <div className="stat"><span className="stat-label">Late</span><span className="stat-value">{att.late}</span></div>
          </div>
          {snap.attendance.recent.length ? (
            <TableWrap>
              <table>
                <thead><tr><th>Date</th><th>Status</th><th>Note</th></tr></thead>
                <tbody>
                  {snap.attendance.recent.map((r, i) => (
                    <tr key={i}><td>{fmtDate(r.date)}</td><td><Pill tone={statusTone(r.status)}>{r.status}</Pill></td><td>{r.note || '—'}</td></tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          ) : <p className="muted">No attendance recorded yet.</p>}
        </SectionCard>
      </div>

      <SectionCard title="Examination results">
        {snap.results.length ? snap.results.map((exam) => (
          <div key={`${exam.exam_title}-${exam.term}-${exam.academic_year}`} className="result-block">
            <h3>{exam.exam_title} <small>{exam.term} · {exam.academic_year}</small></h3>
            <TableWrap>
              <table>
                <thead><tr><th>Subject</th><th>Score</th><th>Grade</th><th>Remark</th></tr></thead>
                <tbody>
                  {exam.subjects.map((s) => (
                    <tr key={s.subject_id}><td>{s.subject_name}</td><td>{s.score} / {s.max_score}</td><td><Pill tone={s.grade === 'F' ? 'danger' : 'info'}>{s.grade}</Pill></td><td>{s.remark}</td></tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
            <p className="result-summary">Total: <strong>{exam.total}</strong> / {exam.max_total} · Average: <strong>{exam.average}%</strong> · Grade: <strong>{exam.grade}</strong></p>
          </div>
        )) : <p className="muted">No results recorded yet.</p>}
      </SectionCard>

      <SectionCard title="School fees">
        <div className="stat-row">
          <div className="stat"><span className="stat-label">Billed</span><span className="stat-value">{fmtMoney(fees.totals.billed)}</span></div>
          <div className="stat"><span className="stat-label">Paid</span><span className="stat-value">{fmtMoney(fees.totals.paid)}</span></div>
          <div className="stat stat-accent"><span className="stat-label">Outstanding</span><span className="stat-value">{fmtMoney(fees.totals.balance)}</span></div>
        </div>
        {fees.invoices.length ? (
          <TableWrap>
            <table>
              <thead><tr><th>Invoice</th><th>Term</th><th>Amount</th><th>Paid</th><th>Balance</th><th>Due date</th><th>Status</th></tr></thead>
              <tbody>
                {fees.invoices.map((i) => (
                  <tr key={i.id}>
                    <td>{i.title}</td><td>{i.term} · {i.academic_year}</td>
                    <td className="money">{fmtMoney(i.amount)}</td><td className="money">{fmtMoney(i.paid)}</td>
                    <td className="money">{fmtMoney(i.balance)}</td><td>{fmtDate(i.due_date)}</td>
                    <td><Pill tone={statusTone(i.status)}>{i.status}</Pill></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        ) : <p className="muted">No invoices on record.</p>}
        {fees.payments.length ? (
          <>
            <h3 className="sub-heading">Recent payments</h3>
            <TableWrap>
              <table>
                <thead><tr><th>Date</th><th>Invoice</th><th>Amount</th><th>Method</th><th>Reference</th></tr></thead>
                <tbody>
                  {fees.payments.map((pay) => (
                    <tr key={pay.id}><td>{fmtDate(pay.paid_at)}</td><td>{pay.invoice_title}</td><td className="money">{fmtMoney(pay.amount)}</td><td>{pay.method}</td><td>{pay.reference || '—'}</td></tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          </>
        ) : null}
      </SectionCard>

      <SectionCard title="Guardians linked to this student">
        {snap.guardians.length ? (
          <TableWrap>
            <table>
              <thead><tr><th>Name</th><th>Relationship</th><th>Email</th><th>Phone</th></tr></thead>
              <tbody>
                {snap.guardians.map((g, i) => (
                  <tr key={i}><td>{g.full_name}</td><td>{g.relationship || 'Guardian'}</td><td>{g.email}</td><td>{g.phone || '—'}</td></tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        ) : <p className="muted">No parent portal account is linked yet.</p>}
      </SectionCard>

      {editing ? <EditModal student={p} classes={classes} onClose={() => setEditing(false)} onDone={() => { setEditing(false); load(); }} /> : null}
      {linking ? <LinkParentModal student={p} onClose={() => setLinking(false)} onDone={() => { load(); }} /> : null}
    </>
  );
}

function EditModal({ student, classes, onClose, onDone }) {
  const [f, setF] = useState({
    first_name: student.first_name || '', middle_name: student.middle_name || '', last_name: student.last_name || '',
    gender: student.gender || '', date_of_birth: student.date_of_birth || '', class_id: student.class_id || '',
    phone: student.phone || '', address: student.address || '', guardian_name: student.guardian_name || '',
    guardian_phone: student.guardian_phone || '', guardian_email: student.guardian_email || '',
    status: student.status || 'active',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (k) => (e) => setF((s) => ({ ...s, [k]: e.target.value }));

  async function submit(e) {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      await api(`/admin/students/${student.id}`, { method: 'PUT', body: f });
      onDone();
    } catch (err) { setError(err.message); }
    setBusy(false);
  }
  return (
    <Modal title="Edit student details" onClose={onClose} wide>
      <form onSubmit={submit} className="form-grid">
        <ErrorBox message={error} />
        <Field label="First name" required><input value={f.first_name} onChange={set('first_name')} required /></Field>
        <Field label="Middle name"><input value={f.middle_name} onChange={set('middle_name')} /></Field>
        <Field label="Surname" required><input value={f.last_name} onChange={set('last_name')} required /></Field>
        <Field label="Gender" required>
          <select value={f.gender} onChange={set('gender')} required>
            <option value="female">Female</option><option value="male">Male</option>
          </select>
        </Field>
        <Field label="Date of birth" required><input type="date" value={f.date_of_birth} onChange={set('date_of_birth')} required /></Field>
        <Field label="Class">
          <select value={f.class_id} onChange={set('class_id')}>
            <option value="">Unassigned</option>
            {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </Field>
        <Field label="Status">
          <select value={f.status} onChange={set('status')}>
            <option value="active">Active</option><option value="graduated">Graduated</option><option value="withdrawn">Withdrawn</option>
          </select>
        </Field>
        <Field label="Phone"><input value={f.phone} onChange={set('phone')} /></Field>
        <Field label="Guardian name"><input value={f.guardian_name} onChange={set('guardian_name')} /></Field>
        <Field label="Guardian phone"><input value={f.guardian_phone} onChange={set('guardian_phone')} /></Field>
        <Field label="Guardian email"><input type="email" value={f.guardian_email} onChange={set('guardian_email')} /></Field>
        <Field label="Address"><input value={f.address} onChange={set('address')} /></Field>
        <div className="form-actions" style={{ gridColumn: '1 / -1' }}>
          <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save changes'}</button>
          <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
        </div>
      </form>
    </Modal>
  );
}

function LinkParentModal({ student, onClose, onDone }) {
  const [f, setF] = useState({ full_name: student.guardian_name || '', email: student.guardian_email || '', phone: student.guardian_phone || '', password: '', relationship: 'parent' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const set = (k) => (e) => setF((s) => ({ ...s, [k]: e.target.value }));

  async function submit(e) {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      const body = { ...f };
      if (!body.password) delete body.password;
      const res = await api(`/admin/students/${student.id}/parent`, { method: 'POST', body });
      setResult(res);
      onDone();
    } catch (err) { setError(err.message); }
    setBusy(false);
  }
  return (
    <Modal title={`Link parent to ${student.first_name} ${student.last_name}`} onClose={onClose}>
      {result ? (
        <>
          <SuccessBox message="Parent portal account linked." />
          <div className="cred-box">
            <h4>Parent sign-in details</h4>
            <p><strong>Email:</strong> {result.credentials.email}</p>
            <p><strong>Password:</strong> <code>{result.credentials.password}</code></p>
            <p className="muted small">Copy the password now — it is only shown once.</p>
          </div>
          <div className="form-actions"><button type="button" className="btn btn-primary" onClick={onClose}>Done</button></div>
        </>
      ) : (
        <form onSubmit={submit} className="form-grid">
          <ErrorBox message={error} />
          <Field label="Parent full name" required><input value={f.full_name} onChange={set('full_name')} required /></Field>
          <Field label="Parent email (sign-in)" required><input type="email" value={f.email} onChange={set('email')} required /></Field>
          <Field label="Phone"><input value={f.phone} onChange={set('phone')} /></Field>
          <Field label="Relationship">
            <select value={f.relationship} onChange={set('relationship')}>
              <option value="parent">Parent</option><option value="mother">Mother</option><option value="father">Father</option><option value="guardian">Guardian</option>
            </select>
          </Field>
          <Field label="Password (optional)" hint="Blank = auto-generate"><input type="password" value={f.password} onChange={set('password')} autoComplete="new-password" /></Field>
          <div className="form-actions" style={{ gridColumn: '1 / -1' }}>
            <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Create & link parent account'}</button>
            <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
          </div>
        </form>
      )}
    </Modal>
  );
}
