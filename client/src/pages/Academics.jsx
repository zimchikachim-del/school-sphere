import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { ErrorBox, Field, Loading, PageHead, SectionCard, SuccessBox, TableWrap } from '../ui.jsx';

export default function Academics() {
  const [data, setData] = useState({ classes: [], subjects: [], assignments: [], teachers: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [cls, setCls] = useState({ name: '', level: '', form_teacher_id: '' });
  const [subj, setSubj] = useState({ name: '', code: '' });
  const [asg, setAsg] = useState({ teacher_id: '', class_id: '', subject_id: '' });
  const [busy, setBusy] = useState('');

  async function load() {
    setLoading(true); setError('');
    try {
      const [c, s, a, t] = await Promise.all([
        api('/admin/classes'), api('/admin/subjects'), api('/admin/assignments'), api('/admin/teachers'),
      ]);
      setData({ classes: c.classes, subjects: s.subjects, assignments: a.assignments, teachers: t.teachers });
    } catch (e) { setError(e.message); }
    setLoading(false);
  }
  useEffect(() => { load(); }, []);

  async function post(key, path, body, reset) {
    setBusy(key); setError(''); setMsg('');
    try {
      await api(path, { method: 'POST', body });
      setMsg('Saved.');
      reset();
      load();
    } catch (e) { setError(e.message); }
    setBusy('');
  }

  async function removeAssignment(id) {
    setError(''); setMsg('');
    try {
      await api(`/admin/assignments/${id}`, { method: 'DELETE' });
      load();
    } catch (e) { setError(e.message); }
  }

  if (loading) return <Loading />;

  return (
    <>
      <PageHead title="Classes & subjects" subtitle="Set up the school's classes, subjects and teaching assignments." />
      <ErrorBox message={error} />
      <SuccessBox message={msg} />

      <div className="grid-2">
        <SectionCard title={`Classes (${data.classes.length})`}>
          <form
            className="inline-form"
            onSubmit={(e) => { e.preventDefault(); post('class', '/admin/classes', cls, () => setCls({ name: '', level: '', form_teacher_id: '' })); }}
          >
            <input placeholder="Class name e.g. SSS 2B" value={cls.name} onChange={(e) => setCls({ ...cls, name: e.target.value })} required aria-label="Class name" />
            <input placeholder="Level e.g. SSS 2" value={cls.level} onChange={(e) => setCls({ ...cls, level: e.target.value })} aria-label="Level" />
            <select value={cls.form_teacher_id} onChange={(e) => setCls({ ...cls, form_teacher_id: e.target.value })} aria-label="Form teacher">
              <option value="">Form teacher (optional)</option>
              {data.teachers.map((t) => <option key={t.id} value={t.id}>{t.full_name}</option>)}
            </select>
            <button type="submit" className="btn btn-primary" disabled={busy === 'class'}>{busy === 'class' ? 'Saving…' : 'Add class'}</button>
          </form>
          <TableWrap>
            <table>
              <thead><tr><th>Class</th><th>Level</th><th>Form teacher</th><th>Students</th></tr></thead>
              <tbody>
                {data.classes.map((c) => (
                  <tr key={c.id}><td>{c.name}</td><td>{c.level || '—'}</td><td>{c.form_teacher || '—'}</td><td>{c.students}</td></tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        </SectionCard>

        <SectionCard title={`Subjects (${data.subjects.length})`}>
          <form
            className="inline-form"
            onSubmit={(e) => { e.preventDefault(); post('subject', '/admin/subjects', subj, () => setSubj({ name: '', code: '' })); }}
          >
            <input placeholder="Subject name e.g. Further Mathematics" value={subj.name} onChange={(e) => setSubj({ ...subj, name: e.target.value })} required aria-label="Subject name" />
            <input placeholder="Code e.g. FMT" value={subj.code} onChange={(e) => setSubj({ ...subj, code: e.target.value })} aria-label="Subject code" />
            <button type="submit" className="btn btn-primary" disabled={busy === 'subject'}>{busy === 'subject' ? 'Saving…' : 'Add subject'}</button>
          </form>
          <TableWrap>
            <table>
              <thead><tr><th>Subject</th><th>Code</th></tr></thead>
              <tbody>
                {data.subjects.map((s) => <tr key={s.id}><td>{s.name}</td><td>{s.code || '—'}</td></tr>)}
              </tbody>
            </table>
          </TableWrap>
        </SectionCard>
      </div>

      <SectionCard title={`Teaching assignments (${data.assignments.length})`}>
        <form
          className="inline-form"
          onSubmit={(e) => { e.preventDefault(); post('asg', '/admin/assignments', asg, () => setAsg({ teacher_id: '', class_id: '', subject_id: '' })); }}
        >
          <select value={asg.teacher_id} onChange={(e) => setAsg({ ...asg, teacher_id: e.target.value })} required aria-label="Teacher">
            <option value="">Select teacher…</option>
            {data.teachers.map((t) => <option key={t.id} value={t.id}>{t.full_name}</option>)}
          </select>
          <select value={asg.class_id} onChange={(e) => setAsg({ ...asg, class_id: e.target.value })} required aria-label="Class">
            <option value="">Select class…</option>
            {data.classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <select value={asg.subject_id} onChange={(e) => setAsg({ ...asg, subject_id: e.target.value })} required aria-label="Subject">
            <option value="">Select subject…</option>
            {data.subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          <button type="submit" className="btn btn-primary" disabled={busy === 'asg'}>{busy === 'asg' ? 'Assigning…' : 'Assign'}</button>
        </form>
        {data.assignments.length ? (
          <TableWrap>
            <table>
              <thead><tr><th>Teacher</th><th>Class</th><th>Subject</th><th /></tr></thead>
              <tbody>
                {data.assignments.map((a) => (
                  <tr key={a.id}>
                    <td>{a.teacher_name}</td><td>{a.class_name}</td><td>{a.subject_name}</td>
                    <td><button type="button" className="btn btn-ghost btn-sm" onClick={() => removeAssignment(a.id)}>Remove</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        ) : <p className="muted">No teaching assignments yet. Assign a teacher to a class and subject so they can enter results.</p>}
      </SectionCard>
    </>
  );
}
