import { useEffect, useMemo, useState } from 'react';
import { api } from '../api.js';
import { ErrorBox, Field, Loading, PageHead, Pill, SectionCard, SuccessBox, TableWrap, useAuth } from '../ui.jsx';

const EXAM_TITLES = ['First Term Examination', 'Mid-Term Test', 'Second Term Examination', 'Third Term Examination'];
const TERMS = ['First Term', 'Second Term', 'Third Term'];

export default function Results() {
  const { user } = useAuth();
  const [tab, setTab] = useState('entry');
  const [classes, setClasses] = useState([]);
  const [subjects, setSubjects] = useState([]);
  const [assignments, setAssignments] = useState([]);
  const [classId, setClassId] = useState('');
  const [subjectId, setSubjectId] = useState('');
  const [examTitle, setExamTitle] = useState(EXAM_TITLES[0]);
  const [term, setTerm] = useState(TERMS[0]);
  const [academicYear, setAcademicYear] = useState('2026/2027');
  const [roster, setRoster] = useState(null);
  const [scores, setScores] = useState({});
  const [sheet, setSheet] = useState(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');

  useEffect(() => {
    (async () => {
      try {
        const [c, s] = await Promise.all([api('/admin/classes'), api('/admin/subjects')]);
        setSubjects(s.subjects);
        if (user.role === 'teacher') {
          const d = await api('/teacher/classes');
          setAssignments(d.assignments);
          const map = new Map();
          for (const a of d.assignments) map.set(a.class_id, a.class_name);
          for (const fc of d.form_classes) if (!map.has(fc.class_id)) map.set(fc.class_id, fc.class_name);
          const list = [...map.entries()].map(([id, name]) => ({ id, name })).sort((a, b) => a.id - b.id);
          setClasses(list);
          if (list.length) setClassId(String(list[0].id));
        } else {
          setClasses(c.classes);
          if (c.classes.length) setClassId(String(c.classes[0].id));
        }
      } catch (e) { setError(e.message); }
    })();
  }, [user.role]);

  // For teachers, subjects are limited to their assignments for the selected class
  const subjectOptions = useMemo(() => {
    if (user.role !== 'teacher') return subjects;
    const allowed = new Set(assignments.filter((a) => String(a.class_id) === String(classId)).map((a) => a.subject_id));
    return subjects.filter((s) => allowed.has(s.id));
  }, [user.role, subjects, assignments, classId]);

  useEffect(() => {
    if (subjectOptions.length && !subjectOptions.some((s) => String(s.id) === String(subjectId))) {
      setSubjectId(String(subjectOptions[0].id));
    } else if (!subjectOptions.length) {
      setSubjectId('');
    }
  }, [subjectOptions]);

  async function loadRoster() {
    if (!classId || !subjectId) return;
    setLoading(true); setError(''); setMsg('');
    try {
      const qs = new URLSearchParams({ class_id: classId, subject_id: subjectId, exam_title: examTitle, term, academic_year: academicYear });
      const r = await api(`/results/roster?${qs}`);
      setRoster(r);
      const sc = {};
      for (const st of r.students) if (st.score !== null && st.score !== undefined) sc[st.student_id] = String(st.score);
      setScores(sc);
    } catch (e) { setError(e.message); setRoster(null); }
    setLoading(false);
  }

  async function loadSheet() {
    if (!classId) return;
    setLoading(true); setError('');
    try {
      const qs = new URLSearchParams({ class_id: classId, exam_title: examTitle, term, academic_year: academicYear });
      const r = await api(`/results/broadsheet?${qs}`);
      setSheet(r);
    } catch (e) { setError(e.message); setSheet(null); }
    setLoading(false);
  }

  useEffect(() => {
    if (tab === 'entry' && subjectId) loadRoster();
    if (tab === 'broadsheet') loadSheet();
  }, [tab, classId, subjectId, examTitle, term, academicYear]);

  async function save() {
    if (!roster) return;
    const entries = [];
    for (const st of roster.students) {
      const raw = scores[st.student_id];
      if (raw === undefined || raw === '') continue;
      entries.push({ student_id: st.student_id, score: Number(raw), max_score: 100 });
    }
    if (!entries.length) { setError('Enter at least one score before saving.'); return; }
    setBusy(true); setError(''); setMsg('');
    try {
      const res = await api('/results', {
        method: 'POST',
        body: { class_id: Number(classId), subject_id: Number(subjectId), exam_title: examTitle, term, academic_year: academicYear, entries },
      });
      setMsg(`Saved ${res.saved} score${res.saved === 1 ? '' : 's'} for ${res.subject_name} · ${res.class_name}.`);
      loadRoster();
    } catch (e) { setError(e.message); }
    setBusy(false);
  }

  const gradePreview = (raw) => {
    const n = Number(raw);
    if (raw === '' || raw === undefined || Number.isNaN(n)) return null;
    if (n >= 70) return 'A';
    if (n >= 60) return 'B';
    if (n >= 50) return 'C';
    if (n >= 45) return 'D';
    if (n >= 40) return 'E';
    return 'F';
  };

  return (
    <>
      <PageHead title="Examination results" subtitle="Enter subject scores and view the class broadsheet with positions." />
      <div className="tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'entry'} className={`tab${tab === 'entry' ? ' active' : ''}`} onClick={() => setTab('entry')}>Score entry</button>
        <button type="button" role="tab" aria-selected={tab === 'broadsheet'} className={`tab${tab === 'broadsheet' ? ' active' : ''}`} onClick={() => setTab('broadsheet')}>Broadsheet</button>
      </div>

      <SectionCard title="Exam & class selection">
        <div className="toolbar">
          <Field label="Class">
            <select value={classId} onChange={(e) => setClassId(e.target.value)}>
              {classes.length === 0 ? <option value="">No classes</option> : null}
              {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </Field>
          {tab === 'entry' ? (
            <Field label="Subject">
              <select value={subjectId} onChange={(e) => setSubjectId(e.target.value)}>
                {subjectOptions.length === 0 ? <option value="">No assigned subjects</option> : null}
                {subjectOptions.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </Field>
          ) : null}
          <Field label="Examination">
            <select value={examTitle} onChange={(e) => setExamTitle(e.target.value)}>
              {EXAM_TITLES.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </Field>
          <Field label="Term">
            <select value={term} onChange={(e) => setTerm(e.target.value)}>
              {TERMS.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </Field>
          <Field label="Academic year">
            <input value={academicYear} onChange={(e) => setAcademicYear(e.target.value)} />
          </Field>
        </div>
      </SectionCard>

      <ErrorBox message={error} />
      <SuccessBox message={msg} />

      {tab === 'entry' ? (
        loading ? <Loading /> : !roster ? (
          <p className="muted">{classes.length ? 'Select a class and subject to load the score sheet.' : 'No classes are available for your account.'}</p>
        ) : (
          <SectionCard
            title={`${roster.subject_name} · ${roster.class_name} · ${roster.exam_title} (${roster.term}, ${roster.academic_year})`}
            actions={<button type="button" className="btn btn-primary" onClick={save} disabled={busy}>{busy ? 'Saving…' : 'Save scores'}</button>}
          >
            {roster.students.length ? (
              <TableWrap>
                <table>
                  <thead><tr><th>Admission no.</th><th>Student</th><th>Score / 100</th><th>Grade</th><th>Previously saved</th></tr></thead>
                  <tbody>
                    {roster.students.map((s) => {
                      const preview = gradePreview(scores[s.student_id]);
                      return (
                        <tr key={s.student_id}>
                          <td><code>{s.admission_no}</code></td>
                          <td>{s.last_name}, {s.first_name}</td>
                          <td>
                            <input
                              type="number" min="0" max="100" step="0.5" inputMode="decimal" className="score-input"
                              value={scores[s.student_id] ?? ''}
                              aria-label={`Score for ${s.first_name} ${s.last_name}`}
                              onChange={(e) => setScores((sc) => ({ ...sc, [s.student_id]: e.target.value }))}
                            />
                          </td>
                          <td>{preview ? <Pill tone={preview === 'F' ? 'danger' : 'info'}>{preview}</Pill> : '—'}</td>
                          <td>{s.score !== null && s.score !== undefined ? `${s.score} (${s.grade})` : <span className="muted">Not saved</span>}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </TableWrap>
            ) : <p className="muted">This class has no active students.</p>}
          </SectionCard>
        )
      ) : (
        loading ? <Loading /> : !sheet ? <p className="muted">Select a class to view the broadsheet.</p> : (
          <SectionCard title={`${sheet.class_name} broadsheet · ${sheet.exam_title} (${sheet.term}, ${sheet.academic_year})`}>
            {sheet.students.length && sheet.subjects.length ? (
              <TableWrap>
                <table>
                  <thead>
                    <tr>
                      <th>Pos.</th><th>Student</th>
                      {sheet.subjects.map((sub) => <th key={sub.id}>{sub.name}</th>)}
                      <th>Total</th><th>Avg %</th><th>Grade</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sheet.students.map((st) => (
                      <tr key={st.student_id}>
                        <td><strong>{st.position}</strong></td>
                        <td>{st.name}<small className="cell-sub">{st.admission_no}</small></td>
                        {sheet.subjects.map((sub) => {
                          const cell = st.scores[sub.id];
                          return <td key={sub.id} className={cell && cell.grade === 'F' ? 'score-low' : ''}>{cell ? cell.score : '—'}</td>;
                        })}
                        <td>{st.total}/{st.max_total}</td>
                        <td><strong>{st.average}%</strong></td>
                        <td><Pill tone={st.grade === 'F' ? 'danger' : 'info'}>{st.grade}</Pill></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableWrap>
            ) : <p className="muted">No results have been entered for this class, exam and term yet.</p>}
          </SectionCard>
        )
      )}
    </>
  );
}
