import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import {
  ErrorBox, Loading, PageHead, Pill, SectionCard, Stat, TableWrap, fmtDate, fmtDateTime, fmtMoney, statusTone, useAuth,
} from '../ui.jsx';

function AnnouncementsList({ items }) {
  if (!items?.length) return <p className="muted">No announcements yet.</p>;
  return (
    <ul className="notice-list">
      {items.map((a) => (
        <li key={a.id} className="notice">
          <div>
            <strong>{a.title}</strong>
            <p>{a.body}</p>
            <small>
              {a.author_name} · {fmtDateTime(a.created_at)}
            </small>
          </div>
        </li>
      ))}
    </ul>
  );
}

function AdminDashboard({ data }) {
  const { stats, attendance_today: att, fees } = data;
  const attendancePct = att.total_students ? Math.round((att.marked / att.total_students) * 100) : 0;
  const feePct = fees.billed ? Math.round((fees.collected / fees.billed) * 100) : 0;
  return (
    <>
      <PageHead title="School overview" subtitle="Enrolment, attendance and finance at a glance." />
      <div className="stats-grid">
        <Stat label="Active students" value={stats.students} hint={`${stats.classes} classes offered`} />
        <Stat label="Teachers" value={stats.teachers} hint={`${stats.subjects} subjects`} />
        <Stat label="Pending applications" value={stats.pending_applications} hint="Awaiting review" accent={stats.pending_applications > 0} />
        <Stat label="Fees outstanding" value={fmtMoney(fees.outstanding)} hint={`${fmtMoney(fees.collected)} collected`} />
      </div>

      <div className="grid grid-2">
        <SectionCard title="Attendance today">
          <p className="big-line">
            {att.present + att.late} present <span className="muted">of {att.total_students} students</span>
          </p>
          <div className="bar">
            <span style={{ width: `${attendancePct}%` }} />
          </div>
          <div className="pill-row">
            <Pill tone="success">Present {att.present}</Pill>
            <Pill tone="warn">Late {att.late}</Pill>
            <Pill tone="danger">Absent {att.absent}</Pill>
            <Pill tone="info">Excused {att.excused}</Pill>
          </div>
          <p className="muted small">{att.marked} attendance records marked today.</p>
        </SectionCard>

        <SectionCard title="Fees · this term">
          <p className="big-line">
            {fmtMoney(fees.collected)} <span className="muted">of {fmtMoney(fees.billed)} billed</span>
          </p>
          <div className="bar">
            <span style={{ width: `${feePct}%` }} />
          </div>
          <p className="muted small">{feePct}% collected · {fmtMoney(fees.outstanding)} outstanding</p>
          <Link to="/app/fees" className="btn btn-ghost btn-sm">
            Open fees ledger
          </Link>
        </SectionCard>
      </div>

      <div className="grid grid-2">
        <SectionCard
          title="Recent applications"
          actions={
            <Link to="/app/applications" className="btn btn-ghost btn-sm">
              View all
            </Link>
          }
        >
          {data.recent_applications.length ? (
            <TableWrap>
              <table>
                <thead>
                  <tr>
                    <th>Applicant</th>
                    <th>Class</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {data.recent_applications.map((a) => (
                    <tr key={a.id}>
                      <td>
                        {a.first_name} {a.last_name}
                        <small className="cell-sub">{a.application_no}</small>
                      </td>
                      <td>{a.class_applying}</td>
                      <td>
                        <Pill tone={statusTone(a.status)}>{a.status}</Pill>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          ) : (
            <p className="muted">No applications yet.</p>
          )}
        </SectionCard>

        <SectionCard
          title="Latest payments"
          actions={
            <Link to="/app/fees" className="btn btn-ghost btn-sm">
              Fees
            </Link>
          }
        >
          {data.recent_payments.length ? (
            <TableWrap>
              <table>
                <thead>
                  <tr>
                    <th>Student</th>
                    <th>Item</th>
                    <th>Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {data.recent_payments.map((p) => (
                    <tr key={p.id}>
                      <td>
                        {p.first_name} {p.last_name}
                      </td>
                      <td>
                        {p.title}
                        <small className="cell-sub">{fmtDate(p.paid_at)} · {p.method}</small>
                      </td>
                      <td className="money">{fmtMoney(p.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          ) : (
            <p className="muted">No payments recorded yet.</p>
          )}
        </SectionCard>
      </div>

      <SectionCard title="Announcements">
        <AnnouncementsList items={data.announcements} />
      </SectionCard>
    </>
  );
}

function TeacherDashboard({ data }) {
  const { user } = useAuth();
  const classes = new Map();
  for (const a of data.assignments) classes.set(a.class_id, { name: a.class_name, students: a.students });
  const totalStudents = [...classes.values()].reduce((s, c) => s + Number(c.students), 0);
  return (
    <>
      <PageHead title={`Welcome, ${user.full_name}`} subtitle="Your classes, attendance and results tools." />
      <div className="stats-grid">
        <Stat label="Assigned classes" value={classes.size} hint={`${data.assignments.length} subject assignments`} />
        <Stat label="Students taught" value={totalStudents} />
        <Stat label="Form classes" value={data.form_classes.length} hint={data.form_classes.map((c) => c.class_name).join(', ') || 'None'} />
        <Stat label="Attendance marked today" value={`${data.attendance_today.filter((a) => a.marked > 0).length} / ${data.attendance_today.length}`} hint="Classes" />
      </div>

      <SectionCard
        title="Attendance today"
        actions={
          <Link to="/app/attendance" className="btn btn-primary btn-sm">
            Mark attendance
          </Link>
        }
      >
        {data.attendance_today.length ? (
          <TableWrap>
            <table>
              <thead>
                <tr>
                  <th>Class</th>
                  <th>Marked</th>
                  <th>Active students</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {data.attendance_today.map((a) => (
                  <tr key={a.class_id}>
                    <td>{a.class_name}</td>
                    <td>
                      {a.marked > 0 ? <Pill tone="success">Done ({a.marked})</Pill> : <Pill tone="warn">Pending</Pill>}
                    </td>
                    <td>{a.total}</td>
                    <td>
                      <Link to={`/app/attendance?class_id=${a.class_id}`} className="btn btn-ghost btn-sm">
                        Open
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        ) : (
          <p className="muted">You are not a form teacher or assigned to any class yet.</p>
        )}
      </SectionCard>

      <SectionCard title="Subject assignments">
        {data.assignments.length ? (
          <TableWrap>
            <table>
              <thead>
                <tr>
                  <th>Class</th>
                  <th>Subject</th>
                  <th>Students</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {data.assignments.map((a) => (
                  <tr key={a.id}>
                    <td>{a.class_name}</td>
                    <td>{a.subject_name}</td>
                    <td>{a.students}</td>
                    <td className="cell-actions">
                      <Link to={`/app/attendance?class_id=${a.class_id}`} className="btn btn-ghost btn-sm">
                        Attendance
                      </Link>
                      <Link to={`/app/results?class_id=${a.class_id}&subject_id=${a.subject_id}`} className="btn btn-ghost btn-sm">
                        Results
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        ) : (
          <p className="muted">No subject assignments yet. Your school administrator assigns teachers to classes and subjects.</p>
        )}
      </SectionCard>

      <SectionCard title="Announcements">
        <AnnouncementsList items={data.announcements} />
      </SectionCard>
    </>
  );
}

function StudentDashboard({ data }) {
  const { profile, attendance: att, latest_results: res, fees } = data;
  return (
    <>
      <PageHead
        title={`Hello, ${profile.first_name}`}
        subtitle={`${profile.class_name || 'Unassigned class'} · Admission ${profile.admission_no}`}
        actions={
          <Link to="/app/records" className="btn btn-primary">
            View full records
          </Link>
        }
      />
      <div className="stats-grid">
        <Stat label="Attendance rate" value={att.rate === null ? '—' : `${att.rate}%`} hint={`${att.present + att.late} present of ${att.total} days`} />
        <Stat label="Latest exam average" value={res ? `${res.average}%` : '—'} hint={res ? `${res.exam_title} · ${res.term}` : 'No results yet'} />
        <Stat label="Latest grade" value={res ? res.grade : '—'} hint={res ? `${res.subjects.length} subjects` : ''} />
        <Stat label="Fee balance" value={fmtMoney(fees.balance)} hint={`${fmtMoney(fees.paid)} paid of ${fmtMoney(fees.billed)}`} />
      </div>

      <SectionCard
        title="Latest examination results"
        actions={
          <Link to="/app/records" className="btn btn-ghost btn-sm">
            All results
          </Link>
        }
      >
        {res ? (
          <>
            <p className="muted small">
              {res.exam_title} · {res.term} · {res.academic_year}
            </p>
            <TableWrap>
              <table>
                <thead>
                  <tr>
                    <th>Subject</th>
                    <th>Score</th>
                    <th>Grade</th>
                    <th>Remark</th>
                  </tr>
                </thead>
                <tbody>
                  {res.subjects.map((s) => (
                    <tr key={s.subject_id}>
                      <td>{s.subject_name}</td>
                      <td>
                        {s.score} / {s.max_score}
                      </td>
                      <td>
                        <Pill tone="info">{s.grade}</Pill>
                      </td>
                      <td>{s.remark}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
            <p className="big-line">
              Total {res.total} / {res.max_total} · Average {res.average}% · Grade {res.grade}
            </p>
          </>
        ) : (
          <p className="muted">No results have been published yet.</p>
        )}
      </SectionCard>

      <SectionCard title="Announcements">
        <AnnouncementsList items={data.announcements} />
      </SectionCard>
    </>
  );
}

function ParentDashboard({ data }) {
  const { user } = useAuth();
  return (
    <>
      <PageHead title={`Welcome, ${user.full_name}`} subtitle="A summary of your children's progress at school." />
      {data.children.length ? (
        <div className="grid grid-2">
          {data.children.map((c) => (
            <article key={c.student_id} className="card child-card">
              <div className="card-head">
                <h2>
                  {c.first_name} {c.last_name}
                </h2>
                <Pill tone="info">{c.class_name || 'Unassigned'}</Pill>
              </div>
              <p className="muted small">
                Admission {c.admission_no} · {c.relationship}
              </p>
              <div className="mini-stats">
                <div>
                  <span>Attendance</span>
                  <strong>{c.attendance_rate === null ? '—' : `${c.attendance_rate}%`}</strong>
                </div>
                <div>
                  <span>Latest average</span>
                  <strong>{c.latest_average === null ? '—' : `${c.latest_average}%`}</strong>
                </div>
                <div>
                  <span>Fee balance</span>
                  <strong>{fmtMoney(c.fee_balance)}</strong>
                </div>
              </div>
              <Link to={`/app/children/${c.student_id}`} className="btn btn-primary btn-sm">
                View records
              </Link>
            </article>
          ))}
        </div>
      ) : (
        <div className="card">
          <p className="muted">No children are linked to this parent account yet. Please contact the school office.</p>
        </div>
      )}
      <SectionCard title="Announcements">
        <AnnouncementsList items={data.announcements} />
      </SectionCard>
    </>
  );
}

export default function Dashboard() {
  const { user } = useAuth();
  const [state, setState] = useState({ loading: true, data: null, error: '' });

  useEffect(() => {
    let active = true;
    api('/dashboard')
      .then((d) => active && setState({ loading: false, data: d, error: '' }))
      .catch((e) => active && setState({ loading: false, data: null, error: e.message }));
    return () => {
      active = false;
    };
  }, []);

  if (state.loading) return <Loading label="Loading dashboard…" />;
  if (state.error) return <ErrorBox message={state.error} />;
  if (!state.data) return null;
  const d = state.data;
  if (d.role === 'admin') return <AdminDashboard data={d} />;
  if (d.role === 'teacher') return <TeacherDashboard data={d} />;
  if (d.role === 'student') return <StudentDashboard data={d} />;
  if (d.role === 'parent') return <ParentDashboard data={d} />;
  return (
    <div className="card">
      <h2>Welcome, {user.full_name}</h2>
      <p className="muted">Use the navigation to continue.</p>
    </div>
  );
}
