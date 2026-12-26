import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import {
  ErrorBox, Field, Loading, Modal, PageHead, Pill, SectionCard, SuccessBox, TableWrap, fmtDate, fmtDateTime, statusTone,
} from '../ui.jsx';

function ApproveForm({ app, onClose, onDone }) {
  const [form, setForm] = useState({ password: '', admission_no: '', create_parent_account: Boolean(app.guardian_email), parent_password: '' });
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));

  async function submit(e) {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      const body = { create_parent_account: form.create_parent_account };
      if (form.password) body.password = form.password;
      if (form.admission_no) body.admission_no = form.admission_no;
      if (form.parent_password) body.parent_password = form.parent_password;
      const res = await api(`/admin/applications/${app.id}/approve`, { method: 'POST', body });
      setResult(res);
      onDone();
    } catch (err) { setError(err.message); }
    setBusy(false);
  }

  if (result) {
    return (
      <>
        <SuccessBox message={`Admitted. Admission number: ${result.admission_no}`} />
        <div className="cred-box">
          <h4>Student sign-in details</h4>
          <p><strong>Email:</strong> {result.credentials.email}</p>
          <p><strong>Password:</strong> <code>{result.credentials.password}</code></p>
          {result.parent_credentials ? (
            <>
              <h4>Parent/guardian sign-in details</h4>
              <p><strong>Email:</strong> {result.parent_credentials.email}</p>
              <p><strong>Password:</strong> <code>{result.parent_credentials.password}</code></p>
            </>
          ) : null}
          <p className="muted small">Copy these details now — passwords are only shown once.</p>
        </div>
        <div className="form-actions">
          <Link to={`/app/students/${result.student_id}`} className="btn btn-primary">Open student record</Link>
          <button type="button" className="btn btn-ghost" onClick={onClose}>Close</button>
        </div>
      </>
    );
  }

  return (
    <form onSubmit={submit} className="form-grid">
      <ErrorBox message={error} />
      <p className="muted small" style={{ gridColumn: '1 / -1' }}>
        Approving creates a student record and a student portal account for <strong>{app.email}</strong>. A password is generated automatically if you leave the field blank.
      </p>
      <Field label="Admission number (optional)" hint="Leave blank to auto-generate">
        <input value={form.admission_no} onChange={set('admission_no')} placeholder="e.g. HACSS/2026/0042" />
      </Field>
      <Field label="Student password (optional)">
        <input type="password" value={form.password} onChange={set('password')} placeholder="Auto-generated if blank" autoComplete="new-password" />
      </Field>
      {app.guardian_email ? (
        <>
          <label className="check-row" style={{ gridColumn: '1 / -1' }}>
            <input type="checkbox" checked={form.create_parent_account} onChange={set('create_parent_account')} />
            <span>Create a parent account for {app.guardian_email} ({app.guardian_name})</span>
          </label>
          {form.create_parent_account ? (
            <Field label="Parent password (optional)">
              <input type="password" value={form.parent_password} onChange={set('parent_password')} placeholder="Auto-generated if blank" autoComplete="new-password" />
            </Field>
          ) : null}
        </>
      ) : (
        <p className="muted small" style={{ gridColumn: '1 / -1' }}>
          This applicant did not provide a guardian email. You can link a parent account later from the student record.
        </p>
      )}
      <div className="form-actions" style={{ gridColumn: '1 / -1' }}>
        <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Approving…' : 'Approve & admit'}</button>
        <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
      </div>
    </form>
  );
}

function RejectForm({ app, onClose, onDone }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(e) {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      await api(`/admin/applications/${app.id}/reject`, { method: 'POST', body: { reason } });
      onDone(); onClose();
    } catch (err) { setError(err.message); }
    setBusy(false);
  }
  return (
    <form onSubmit={submit} className="form-grid">
      <ErrorBox message={error} />
      <Field label="Reason for declining (optional)" hint="Recorded for the school's records">
        <textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Assessment score below admission cut-off" />
      </Field>
      <div className="form-actions" style={{ gridColumn: '1 / -1' }}>
        <button type="submit" className="btn btn-danger" disabled={busy}>{busy ? 'Saving…' : 'Decline application'}</button>
        <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
      </div>
    </form>
  );
}

export default function Applications() {
  const [tab, setTab] = useState('pending');
  const [apps, setApps] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [approving, setApproving] = useState(null);
  const [rejecting, setRejecting] = useState(null);

  async function load(which) {
    setLoading(true); setError('');
    try {
      const d = await api(`/admin/applications${which === 'all' ? '' : `?status=${which}`}`);
      setApps(d.applications);
    } catch (e) { setError(e.message); }
    setLoading(false);
  }
  useEffect(() => { load(tab); }, [tab]);

  const tabs = [['pending', 'Pending'], ['approved', 'Approved'], ['rejected', 'Declined'], ['all', 'All']];

  return (
    <>
      <PageHead title="Applications" subtitle="Review online student registration submissions and admit students." />
      <div className="tabs" role="tablist">
        {tabs.map(([key, label]) => (
          <button key={key} type="button" role="tab" aria-selected={tab === key} className={`tab${tab === key ? ' active' : ''}`} onClick={() => setTab(key)}>
            {label}
          </button>
        ))}
      </div>
      <ErrorBox message={error} />
      {loading ? <Loading /> : (
        <SectionCard title={`${tabs.find((t) => t[0] === tab)[1]} applications (${apps.length})`}>
          {apps.length ? (
            <TableWrap>
              <table>
                <thead>
                  <tr>
                    <th>Reference</th>
                    <th>Applicant</th>
                    <th>Applying for</th>
                    <th>Guardian</th>
                    <th>Submitted</th>
                    <th>Status</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {apps.map((a) => (
                    <tr key={a.id}>
                      <td><code>{a.application_no}</code></td>
                      <td>
                        {a.first_name} {a.last_name}
                        <small className="cell-sub">{a.email}</small>
                      </td>
                      <td>{a.class_applying}</td>
                      <td>
                        {a.guardian_name}
                        <small className="cell-sub">{a.guardian_phone}</small>
                      </td>
                      <td>{fmtDate(a.created_at)}</td>
                      <td><Pill tone={statusTone(a.status)}>{a.status}</Pill></td>
                      <td className="cell-actions">
                        {a.status === 'pending' ? (
                          <>
                            <button type="button" className="btn btn-primary btn-sm" onClick={() => setApproving(a)}>Approve</button>
                            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setRejecting(a)}>Decline</button>
                          </>
                        ) : a.student_id ? (
                          <Link to={`/app/students/${a.student_id}`} className="btn btn-ghost btn-sm">Record</Link>
                        ) : (
                          <span className="muted small">{a.rejection_reason || fmtDateTime(a.reviewed_at)}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          ) : (
            <p className="muted">No applications in this view.</p>
          )}
        </SectionCard>
      )}
      {approving ? (
        <Modal title={`Approve ${approving.first_name} ${approving.last_name}`} onClose={() => setApproving(null)}>
          <ApproveForm app={approving} onClose={() => setApproving(null)} onDone={() => load(tab)} />
        </Modal>
      ) : null}
      {rejecting ? (
        <Modal title={`Decline ${rejecting.first_name} ${rejecting.last_name}`} onClose={() => setRejecting(null)}>
          <RejectForm app={rejecting} onClose={() => setRejecting(null)} onDone={() => load(tab)} />
        </Modal>
      ) : null}
    </>
  );
}
