import { useEffect, useMemo, useState } from 'react';
import { api } from '../api.js';
import {
  ErrorBox, Field, Loading, Modal, PageHead, Pill, SectionCard, Stat, SuccessBox, TableWrap, fmtDate, fmtMoney, statusTone,
} from '../ui.jsx';

const METHODS = ['Cash', 'Bank transfer', 'Card', 'POS', 'Cheque'];

function NewInvoiceModal({ students, onClose, onDone }) {
  const [form, setForm] = useState({ student_id: '', title: '', term: 'First Term', academic_year: '2026/2027', amount: '', due_date: '' });
  const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  async function submit(e) {
    e.preventDefault(); setBusy(true); setError('');
    try {
      await api('/admin/fees/invoices', { method: 'POST', body: { ...form, student_id: Number(form.student_id), amount: Number(form.amount) } });
      onDone('Invoice created.');
    } catch (err) { setError(err.message); setBusy(false); }
  }
  return (
    <Modal title="New fee invoice" onClose={onClose}>
      <form className="form-grid" onSubmit={submit}>
        <Field label="Student" required>
          <select value={form.student_id} onChange={set('student_id')} required>
            <option value="">Select student…</option>
            {students.map((s) => <option key={s.id} value={s.id}>{s.last_name}, {s.first_name} ({s.admission_no})</option>)}
          </select>
        </Field>
        <Field label="Title" required><input value={form.title} onChange={set('title')} placeholder="e.g. First Term Tuition" required /></Field>
        <Field label="Term"><select value={form.term} onChange={set('term')}>{['First Term', 'Second Term', 'Third Term'].map((t) => <option key={t}>{t}</option>)}</select></Field>
        <Field label="Academic year"><input value={form.academic_year} onChange={set('academic_year')} /></Field>
        <Field label="Amount (₦)" required><input type="number" min="1" step="0.01" value={form.amount} onChange={set('amount')} required /></Field>
        <Field label="Due date"><input type="date" value={form.due_date} onChange={set('due_date')} /></Field>
        <ErrorBox message={error} />
        <div className="modal-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Creating…' : 'Create invoice'}</button>
        </div>
      </form>
    </Modal>
  );
}

function BulkInvoiceModal({ classes, onClose, onDone }) {
  const [form, setForm] = useState({ class_id: '', title: '', term: 'First Term', academic_year: '2026/2027', amount: '', due_date: '' });
  const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  async function submit(e) {
    e.preventDefault(); setBusy(true); setError('');
    try {
      const res = await api('/admin/fees/invoices/bulk', { method: 'POST', body: { ...form, class_id: Number(form.class_id), amount: Number(form.amount) } });
      onDone(`Created ${res.created} invoice${res.created === 1 ? '' : 's'} for ${res.class_name}.`);
    } catch (err) { setError(err.message); setBusy(false); }
  }
  return (
    <Modal title="Bulk class invoice" onClose={onClose}>
      <form className="form-grid" onSubmit={submit}>
        <Field label="Class" required>
          <select value={form.class_id} onChange={set('class_id')} required>
            <option value="">Select class…</option>
            {classes.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.students} students)</option>)}
          </select>
        </Field>
        <Field label="Title" required><input value={form.title} onChange={set('title')} placeholder="e.g. Second Term Tuition" required /></Field>
        <Field label="Term"><select value={form.term} onChange={set('term')}>{['First Term', 'Second Term', 'Third Term'].map((t) => <option key={t}>{t}</option>)}</select></Field>
        <Field label="Academic year"><input value={form.academic_year} onChange={set('academic_year')} /></Field>
        <Field label="Amount per student (₦)" required><input type="number" min="1" step="0.01" value={form.amount} onChange={set('amount')} required /></Field>
        <Field label="Due date"><input type="date" value={form.due_date} onChange={set('due_date')} /></Field>
        <ErrorBox message={error} />
        <div className="modal-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Creating…' : 'Create invoices'}</button>
        </div>
      </form>
    </Modal>
  );
}

function PaymentModal({ invoice, invoices, onClose, onDone }) {
  const [form, setForm] = useState({
    invoice_id: invoice ? String(invoice.id) : '',
    amount: invoice ? String(invoice.balance) : '',
    method: METHODS[0],
    reference: '',
    paid_at: new Date().toISOString().slice(0, 10),
  });
  const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const byId = useMemo(() => Object.fromEntries(invoices.map((i) => [String(i.id), i])), [invoices]);
  const selected = invoice ? invoice : byId[form.invoice_id];
  async function submit(e) {
    e.preventDefault(); setBusy(true); setError('');
    try {
      await api('/admin/fees/payments', { method: 'POST', body: { ...form, invoice_id: Number(form.invoice_id), amount: Number(form.amount) } });
      onDone('Payment recorded.');
    } catch (err) { setError(err.message); setBusy(false); }
  }
  return (
    <Modal title="Record fee payment" onClose={onClose}>
      <form className="form-grid" onSubmit={submit}>
        <Field label="Invoice" required>
          {invoice ? (
            <input value={`${invoice.title} · ${invoice.first_name} ${invoice.last_name} (balance ${fmtMoney(invoice.balance)})`} disabled />
          ) : (
            <select value={form.invoice_id} onChange={set('invoice_id')} required>
              <option value="">Select invoice…</option>
              {invoices.filter((i) => i.balance > 0).map((i) => (
                <option key={i.id} value={i.id}>{i.first_name} {i.last_name} — {i.title} (bal {fmtMoney(i.balance)})</option>
              ))}
            </select>
          )}
        </Field>
        {selected ? <p className="hint">Outstanding balance on this invoice: <strong>{fmtMoney(selected.balance)}</strong></p> : null}
        <Field label="Amount paid (₦)" required><input type="number" min="1" step="0.01" value={form.amount} onChange={set('amount')} required /></Field>
        <Field label="Method"><select value={form.method} onChange={set('method')}>{METHODS.map((m) => <option key={m}>{m}</option>)}</select></Field>
        <Field label="Reference"><input value={form.reference} onChange={set('reference')} placeholder="Teller / transfer reference" /></Field>
        <Field label="Paid on"><input type="date" value={form.paid_at} onChange={set('paid_at')} /></Field>
        <ErrorBox message={error} />
        <div className="modal-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Recording…' : 'Record payment'}</button>
        </div>
      </form>
    </Modal>
  );
}

export default function Fees() {
  const [tab, setTab] = useState('invoices');
  const [data, setData] = useState({ invoices: [], payments: [], totals: null });
  const [students, setStudents] = useState([]);
  const [classes, setClasses] = useState([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [modal, setModal] = useState(null);

  async function load(q = search) {
    setLoading(true); setError('');
    try {
      const d = await api(`/admin/fees?search=${encodeURIComponent(q)}`);
      setData(d);
    } catch (e) { setError(e.message); }
    setLoading(false);
  }

  useEffect(() => {
    (async () => {
      try {
        const [s, c] = await Promise.all([api('/admin/students'), api('/admin/classes')]);
        setStudents(s.students);
        setClasses(c.classes);
      } catch (e) { setError(e.message); }
    })();
    load('');
  }, []);

  function done(m) { setMsg(m); setModal(null); load(); setTab('invoices'); }

  const totals = data.totals || { billed: 0, collected: 0, outstanding: 0 };

  return (
    <>
      <PageHead
        title="School fees"
        subtitle="Invoice students for term fees and record payments."
        actions={
          <>
            <button type="button" className="btn btn-ghost" onClick={() => setModal({ type: 'bulk' })}>Bulk class invoice</button>
            <button type="button" className="btn btn-ghost" onClick={() => setModal({ type: 'payment' })}>Record payment</button>
            <button type="button" className="btn btn-primary" onClick={() => setModal({ type: 'new' })}>New invoice</button>
          </>
        }
      />
      <ErrorBox message={error} />
      <SuccessBox message={msg} />
      {loading && !data.invoices.length ? <Loading /> : (
        <>
          <div className="stats">
            <Stat label="Total billed" value={fmtMoney(totals.billed)} />
            <Stat label="Collected" value={fmtMoney(totals.collected)} accent="success" />
            <Stat label="Outstanding" value={fmtMoney(totals.outstanding)} accent="danger" />
            <Stat label="Invoices" value={data.invoices.length} hint="In current view" />
          </div>
          <div className="tabs" role="tablist">
            <button type="button" role="tab" aria-selected={tab === 'invoices'} className={`tab${tab === 'invoices' ? ' active' : ''}`} onClick={() => setTab('invoices')}>Invoices</button>
            <button type="button" role="tab" aria-selected={tab === 'payments'} className={`tab${tab === 'payments' ? ' active' : ''}`} onClick={() => setTab('payments')}>Payments</button>
          </div>
          {tab === 'invoices' ? (
            <SectionCard
              title="Fee invoices"
              actions={
                <form className="inline-search" onSubmit={(e) => { e.preventDefault(); load(); }}>
                  <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search student, invoice no., title" aria-label="Search invoices" />
                  <button type="submit" className="btn btn-ghost">Search</button>
                </form>
              }
            >
              {data.invoices.length ? (
                <TableWrap>
                  <table>
                    <thead><tr><th>Invoice no.</th><th>Student</th><th>Title</th><th>Term / Year</th><th>Due</th><th>Amount</th><th>Paid</th><th>Balance</th><th>Status</th><th></th></tr></thead>
                    <tbody>
                      {data.invoices.map((i) => (
                        <tr key={i.id}>
                          <td><code>{i.invoice_no}</code></td>
                          <td>{i.last_name}, {i.first_name}<small className="cell-sub">{i.admission_no} · {i.class_name}</small></td>
                          <td>{i.title}</td>
                          <td>{i.term}<small className="cell-sub">{i.academic_year}</small></td>
                          <td>{fmtDate(i.due_date)}</td>
                          <td>{fmtMoney(i.amount)}</td>
                          <td>{fmtMoney(i.paid)}</td>
                          <td><strong>{fmtMoney(i.balance)}</strong></td>
                          <td><Pill tone={statusTone(i.status)}>{i.status}</Pill></td>
                          <td>{i.balance > 0 ? <button type="button" className="btn btn-sm btn-ghost" onClick={() => setModal({ type: 'payment', invoice: i })}>Record payment</button> : null}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </TableWrap>
              ) : <p className="muted">No invoices found{search ? ` for “${search}”` : ''}.</p>}
            </SectionCard>
          ) : (
            <SectionCard title="Recent payments">
              {data.payments.length ? (
                <TableWrap>
                  <table>
                    <thead><tr><th>Date</th><th>Student</th><th>Invoice</th><th>Amount</th><th>Method</th><th>Reference</th><th>Recorded by</th></tr></thead>
                    <tbody>
                      {data.payments.map((p) => (
                        <tr key={p.id}>
                          <td>{fmtDate(p.paid_at)}</td>
                          <td>{p.last_name}, {p.first_name}</td>
                          <td>{p.title}</td>
                          <td>{fmtMoney(p.amount)}</td>
                          <td>{p.method}</td>
                          <td>{p.reference || '—'}</td>
                          <td>{p.recorded_by_name || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </TableWrap>
              ) : <p className="muted">No payments recorded yet.</p>}
            </SectionCard>
          )}
        </>
      )}
      {modal?.type === 'new' ? <NewInvoiceModal students={students} onClose={() => setModal(null)} onDone={done} /> : null}
      {modal?.type === 'bulk' ? <BulkInvoiceModal classes={classes} onClose={() => setModal(null)} onDone={done} /> : null}
      {modal?.type === 'payment' ? <PaymentModal invoice={modal.invoice} invoices={data.invoices} onClose={() => setModal(null)} onDone={done} /> : null}
    </>
  );
}
