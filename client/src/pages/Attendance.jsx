import { useEffect, useMemo, useState } from 'react';
import { api } from '../api.js';
import { ErrorBox, Loading, PageHead, Pill, SectionCard, SuccessBox, TableWrap, fmtDate, statusTone, useAuth } from '../ui.jsx';

const STATUSES = [
  ['present', 'Present'],
  ['late', 'Late'],
  ['absent', 'Absent'],
  ['excused', 'Excused'],
];

function todayStr() {
  const d = new Date();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

export default function Attendance() {
  const { user } = useAuth();
  const [classes, setClasses] = useState([]);
  const [classId, setClassId] = useState('');
  const [date, setDate] = useState(todayStr());
  const [roster, setRoster] = useState(null);
  const [marks, setMarks] = useState({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');

  useEffect(() => {
    (async () => {
      try {
        if (user.role === 'teacher') {
          const d = await api('/teacher/classes');
          const map = new Map();
          for (const a of d.assignments) map.set(a.class_id, a.class_name);
          for (const c of d.form_classes) map.set(c.class_id, c.class_name);
          const list = [...map.entries()].map(([id, name]) => ({ id, name })).sort((a, b) => a.id - b.id);
          setClasses(list);
          if (list.length) setClassId(String(list[0].id));
          setLoading(false);
        } else {
          const d = await api('/admin/classes');
          setClasses(d.classes);
          if (d.classes.length) setClassId(String(d.classes[0].id));
          setLoading(false);
        }
      } catch (e) {
        setError(e.message);
        setLoading(false);
      }
    })();
  }, [user.role]);

  async function loadRoster(cid = classId, d = date) {
    if (!cid) { setRoster(null); return; }
    setLoading(true); setError(''); setMsg('');
    try {
      const r = await api(`/attendance/roster?class_id=${cid}&date=${d}`);
      setRoster(r);
      const m = {};
      for (const s of r.students) if (s.status) m[s.student_id] = s.status;
      setMarks(m);
    } catch (e) { setError(e.message); setRoster(null); }
    setLoading(false);
  }
  useEffect(() => { if (classId) loadRoster(classId, date); }, [classId, date]);

  const counts = useMemo(() => {
    const c = { present: 0, late: 0, absent: 0, excused: 0, unmarked: 0 };
    if (!roster) return c;
    for (const s of roster.students) {
      const st = marks[s.student_id];
      if (st) c[st] += 1; else c.unmarked += 1;
    }
    return c;
  }, [roster, marks]);

  function markAll(status) {
    if (!roster) return;
    const m = {};
    for (const s of roster.students) m[s.student_id] = status;
    setMarks(m);
  }

  async function save() {
    if (!roster) return;
    const records = Object.entries(marks).map(([student_id, status]) => ({ student_id: Number(student_id), status }));
    if (!records.length) { setError('Mark at least one student before saving.'); return; }
    setBusy(true); setError(''); setMsg('');
    try {
      const res = await api('/attendance', { method: 'POST', body: { class_id: Number(classId), date, records } });
      setMsg(`Attendance saved for ${res.class_name} on ${fmtDate(res.date)} (${res.marked} student${res.marked === 1 ? '' : 's'}).`);
      loadRoster();
    } catch (e) { setError(e.message); }
    setBusy(false);
  }

  return (
    <>
      <PageHead title="Attendance" subtitle="Mark daily attendance for your class. Existing entries are updated when re-saved." />
      <div className="toolbar">
        <select value={classId} onChange={(e) => setClassId(e.target.value)} aria-label="Class">
          {classes.length === 0 ? <option value="">No classes available</option> : null}
          {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <input type="date" value={date} max={todayStr()} onChange={(e) => setDate(e.target.value)} aria-label="Attendance date" />
        <button type="button" className="btn btn-ghost" onClick={() => markAll('present')} disabled={!roster}>Mark all present</button>
      </div>
      <ErrorBox message={error} />
      <SuccessBox message={msg} />
      {loading ? <Loading /> : !roster ? (
        <p className="muted">{classes.length ? 'Select a class.' : 'You have no assigned classes yet. Ask your school administrator to assign you to a class.'}</p>
      ) : (
        <SectionCard
          title={`${roster.class_name} · ${fmtDate(roster.date)}`}
          actions={<button type="button" className="btn btn-primary" onClick={save} disabled={busy}>{busy ? 'Saving…' : 'Save attendance'}</button>}
        >
          <div className="chip-row">
            <Pill tone="success">Present {counts.present}</Pill>
            <Pill tone="warn">Late {counts.late}</Pill>
            <Pill tone="danger">Absent {counts.absent}</Pill>
            <Pill tone="info">Excused {counts.excused}</Pill>
            <Pill tone="neutral">Unmarked {counts.unmarked}</Pill>
          </div>
          {roster.students.length ? (
            <TableWrap>
              <table>
                <thead><tr><th>Admission no.</th><th>Student</th><th>Status</th></tr></thead>
                <tbody>
                  {roster.students.map((s) => (
                    <tr key={s.student_id}>
                      <td><code>{s.admission_no}</code></td>
                      <td>{s.last_name}, {s.first_name}</td>
                      <td>
                        <div className="seg" role="group" aria-label={`Attendance for ${s.first_name} ${s.last_name}`}>
                          {STATUSES.map(([key, label]) => (
                            <button
                              key={key}
                              type="button"
                              className={`seg-btn${marks[s.student_id] === key ? ` active seg-${key}` : ''}`}
                              aria-pressed={marks[s.student_id] === key}
                              onClick={() => setMarks((m) => ({ ...m, [s.student_id]: key }))}
                            >
                              {label}
                            </button>
                          ))}
                        </div>
                        {s.status ? <small className="cell-sub">Saved: <Pill tone={statusTone(s.status)}>{s.status}</Pill></small> : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          ) : <p className="muted">This class has no active students.</p>}
        </SectionCard>
      )}
    </>
  );
}
