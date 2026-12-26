import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  initDb,
  all,
  get,
  run,
  insert,
  persist,
  isDirty,
  gradeFor,
  invoiceStatus,
  notify,
  notifyRole,
} from './db.js';
import {
  hashPassword,
  verifyPassword,
  newToken,
  newPassword,
  isValidEmail,
  createRateLimiter,
} from './security.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.resolve(__dirname, '../dist');
const SESSION_TTL_DAYS = 7;

function nowIso() {
  return new Date().toISOString();
}

function today() {
  return new Date().toISOString().slice(0, 10);
}

function parseCookies(header) {
  const out = {};
  for (const part of String(header || '').split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) out[k] = decodeURIComponent(v);
  }
  return out;
}

function str(v) {
  return v === undefined || v === null ? '' : String(v).trim();
}

function num(v) {
  if (v === '' || v === null || v === undefined) return NaN;
  return Number(v);
}

function isDateStr(v) {
  return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
}

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function fail(status, message) {
  throw new HttpError(status, message);
}

export async function createApp() {
  await initDb();
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));

  // Basic same-origin enforcement for mutating requests (defends cookie-auth CSRF).
  app.use((req, _res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    const origin = req.headers.origin;
    if (origin) {
      try {
        if (new URL(origin).host !== req.headers.host) return next(new HttpError(403, 'Cross-origin request blocked'));
      } catch {
        return next(new HttpError(403, 'Cross-origin request blocked'));
      }
    }
    next();
  });

  // Persist the sql.js database after every mutating API request.
  app.use((req, res, next) => {
    if (req.method !== 'GET' && req.url.startsWith('/api/')) {
      res.on('finish', () => {
        if (isDirty()) {
          try {
            persist();
          } catch (err) {
            console.error('persist failed', err.message);
          }
        }
      });
    }
    next();
  });

  // ---------- Session handling ----------
  app.use((req, res, next) => {
    const cookies = parseCookies(req.headers.cookie);
    req.sessionToken = cookies.ss_session || null;
    req.user = null;
    if (req.sessionToken) {
      const row = get(
        `SELECT s.token, s.expires_at, u.id AS user_id, u.school_id, u.email, u.full_name, u.role, u.phone, u.is_active
         FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ?`,
        [req.sessionToken]
      );
      if (row && row.expires_at > nowIso() && Number(row.is_active) === 1) {
        req.user = {
          id: row.user_id,
          school_id: row.school_id,
          email: row.email,
          full_name: row.full_name,
          role: row.role,
          phone: row.phone,
        };
      } else {
        run('DELETE FROM sessions WHERE token = ?', [req.sessionToken]);
      }
    }
    next();
  });

  function requireAuth(req) {
    if (!req.user) fail(401, 'Please sign in to continue');
    return req.user;
  }

  function requireRole(...roles) {
    return (req) => {
      const user = requireAuth(req);
      if (!roles.includes(user.role)) fail(403, 'You do not have permission to perform this action');
      return user;
    };
  }

  function requireSchoolUser(req, roles) {
    const user = requireAuth(req);
    if (roles && !roles.includes(user.role)) fail(403, 'You do not have permission to perform this action');
    if (!user.school_id) fail(403, 'This account is not attached to a school');
    return user;
  }

  function schoolRow(schoolId) {
    return get('SELECT id, name, slug, short_name, motto, address, phone, email, primary_color, created_at FROM schools WHERE id = ?', [schoolId]);
  }

  function setSessionCookie(req, res, token, maxAgeSec) {
    const secure = req.secure || process.env.NODE_ENV === 'production' || process.env.FORCE_SECURE_COOKIE === '1';
    const parts = [`ss_session=${token}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${maxAgeSec}`];
    if (secure) parts.push('Secure');
    res.setHeader('Set-Cookie', parts.join('; '));
  }

  // ---------- Shared query helpers ----------
  function getStudentSnapshot(schoolId, studentId) {
    const profile = get(
      `SELECT s.*, c.name AS class_name, c.level AS class_level, u.email AS account_email
       FROM students s LEFT JOIN classes c ON c.id = s.class_id LEFT JOIN users u ON u.id = s.user_id
       WHERE s.id = ? AND s.school_id = ?`,
      [studentId, schoolId]
    );
    if (!profile) fail(404, 'Student not found');

    const attRows = all('SELECT status, COUNT(*) AS c FROM attendance WHERE school_id = ? AND student_id = ? GROUP BY status', [schoolId, studentId]);
    const att = { present: 0, absent: 0, late: 0, excused: 0, total: 0 };
    for (const r of attRows) {
      att[r.status] = Number(r.c);
      att.total += Number(r.c);
    }
    const presentish = att.present + att.late;
    att.rate = att.total ? Math.round((presentish / att.total) * 100) : null;
    const recentAttendance = all(
      'SELECT date, status, note FROM attendance WHERE school_id = ? AND student_id = ? ORDER BY date DESC LIMIT 12',
      [schoolId, studentId]
    );

    const resultRows = all(
      `SELECT r.id, r.exam_title, r.term, r.academic_year, r.score, r.max_score, r.grade, r.created_at,
              sub.name AS subject_name, sub.id AS subject_id
       FROM results r JOIN subjects sub ON sub.id = r.subject_id
       WHERE r.school_id = ? AND r.student_id = ?
       ORDER BY r.academic_year DESC, r.term DESC, r.exam_title, sub.name`,
      [schoolId, studentId]
    );
    const groups = new Map();
    for (const r of resultRows) {
      const key = `${r.exam_title}|${r.term}|${r.academic_year}`;
      if (!groups.has(key)) groups.set(key, { exam_title: r.exam_title, term: r.term, academic_year: r.academic_year, subjects: [] });
      groups.get(key).subjects.push({
        subject_id: r.subject_id,
        subject_name: r.subject_name,
        score: r.score,
        max_score: r.max_score,
        grade: r.grade,
        remark: gradeFor(r.score, r.max_score).remark,
      });
    }
    const results = [...groups.values()].map((g) => {
      const total = g.subjects.reduce((s, x) => s + Number(x.score), 0);
      const maxTotal = g.subjects.reduce((s, x) => s + Number(x.max_score), 0);
      const average = maxTotal ? Math.round((total / maxTotal) * 1000) / 10 : 0;
      return { ...g, total, max_total: maxTotal, average, grade: gradeFor(average, 100).grade };
    });

    const invoices = all(
      `SELECT i.id, i.title, i.term, i.academic_year, i.amount, i.due_date, i.status, i.created_at,
              COALESCE((SELECT SUM(p.amount) FROM fee_payments p WHERE p.invoice_id = i.id), 0) AS paid
       FROM fee_invoices i WHERE i.school_id = ? AND i.student_id = ? ORDER BY i.id DESC`,
      [schoolId, studentId]
    ).map((i) => {
      const paid = Number(i.paid);
      return { ...i, amount: Number(i.amount), paid, balance: Math.max(0, Number(i.amount) - paid), status: invoiceStatus(Number(i.amount), paid) };
    });
    const payments = all(
      `SELECT p.id, p.invoice_id, p.amount, p.method, p.reference, p.paid_at, i.title AS invoice_title
       FROM fee_payments p JOIN fee_invoices i ON i.id = p.invoice_id
       WHERE p.school_id = ? AND p.student_id = ? ORDER BY p.paid_at DESC LIMIT 50`,
      [schoolId, studentId]
    );
    const fees = {
      invoices,
      payments,
      totals: {
        billed: invoices.reduce((s, i) => s + i.amount, 0),
        paid: invoices.reduce((s, i) => s + i.paid, 0),
        balance: invoices.reduce((s, i) => s + i.balance, 0),
      },
    };

    const guardians = all(
      `SELECT u.full_name, u.email, u.phone, pl.relationship
       FROM parent_links pl JOIN users u ON u.id = pl.parent_user_id
       WHERE pl.school_id = ? AND pl.student_id = ?`,
      [schoolId, studentId]
    );

    return {
      profile,
      attendance: { summary: att, recent: recentAttendance },
      results,
      fees,
      guardians,
    };
  }

  function nextSequence(schoolId, prefix, table, column) {
    const rows = all(`SELECT ${column} AS v FROM ${table} WHERE school_id = ?`, [schoolId]);
    let max = 0;
    for (const r of rows) {
      const m = String(r.v || '').match(/(\d+)\s*$/);
      if (m) max = Math.max(max, Number(m[1]));
    }
    return `${prefix}${String(max + 1).padStart(4, '0')}`;
  }

  function createStudentAccount(school, { admissionNo, password, ...s }) {
    const email = str(s.email).toLowerCase();
    if (email) {
      const existing = get('SELECT id FROM users WHERE email = ?', [email]);
      if (existing) fail(409, `An account already exists for ${email}`);
    }
    const pass = password || newPassword('Student');
    let userId = null;
    if (email) {
      userId = insert(
        'INSERT INTO users (school_id, email, password_hash, full_name, role, phone, created_at) VALUES (?,?,?,?,?,?,?)',
        [school.id, email, hashPassword(pass), `${s.first_name} ${s.last_name}`, 'student', s.phone || null, nowIso()]
      );
    }
    const studentId = insert(
      `INSERT INTO students (school_id, user_id, admission_no, first_name, middle_name, last_name, gender, date_of_birth, class_id,
        guardian_name, guardian_phone, guardian_email, address, previous_school, status, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        school.id,
        userId,
        admissionNo,
        s.first_name,
        s.middle_name || null,
        s.last_name,
        s.gender || null,
        isDateStr(s.date_of_birth) ? s.date_of_birth : null,
        s.class_id || null,
        s.guardian_name || null,
        s.guardian_phone || null,
        s.guardian_email || null,
        s.address || null,
        s.previous_school || null,
        'active',
        nowIso(),
      ]
    );
    return { studentId, userId, password: email ? pass : null };
  }

  function teacherClassIds(teacherId, schoolId) {
    const rows = all(
      `SELECT class_id FROM teacher_assignments WHERE teacher_id = ? AND school_id = ?
       UNION SELECT id AS class_id FROM classes WHERE form_teacher_id = ? AND school_id = ?`,
      [teacherId, schoolId, teacherId, schoolId]
    );
    return rows.map((r) => r.class_id);
  }

  function assertClassInSchool(schoolId, classId) {
    const row = get('SELECT id, name, level FROM classes WHERE id = ? AND school_id = ?', [classId, schoolId]);
    if (!row) fail(404, 'Class not found');
    return row;
  }

  // ---------- Rate limiters ----------
  const loginLimiter = createRateLimiter({ limit: 12, windowMs: 10 * 60 * 1000 });
  const applyLimiter = createRateLimiter({ limit: 30, windowMs: 60 * 60 * 1000 });

  // ================= PUBLIC =================
  app.get('/api/health', (req, res) => res.json({ ok: true, name: 'SchoolSphere', time: nowIso() }));

  app.get('/api/public/schools', (req, res) => {
    const rows = all(
      `SELECT sc.id, sc.name, sc.slug, sc.short_name, sc.motto, sc.address, sc.phone, sc.email, sc.primary_color, sc.created_at,
              (SELECT COUNT(*) FROM students st WHERE st.school_id = sc.id AND st.status = 'active') AS students,
              (SELECT COUNT(*) FROM users u WHERE u.school_id = sc.id AND u.role = 'teacher' AND u.is_active = 1) AS teachers,
              (SELECT COUNT(*) FROM classes c WHERE c.school_id = sc.id) AS classes
       FROM schools sc ORDER BY sc.id`
    );
    res.json({ schools: rows });
  });

  app.get('/api/public/schools/:slug', (req, res) => {
    const school = get('SELECT id, name, slug, short_name, motto, address, phone, email, primary_color FROM schools WHERE slug = ?', [req.params.slug]);
    if (!school) fail(404, 'School not found');
    const classes = all('SELECT id, name, level FROM classes WHERE school_id = ? ORDER BY id', [school.id]);
    res.json({ school, classes });
  });

  app.post('/api/public/schools/:slug/applications', (req, res) => {
    const rl = applyLimiter(req.ip || 'unknown');
    if (!rl.allowed) fail(429, 'Too many applications submitted from this network. Please try again later.');
    const school = get('SELECT * FROM schools WHERE slug = ?', [req.params.slug]);
    if (!school) fail(404, 'School not found');
    const b = req.body || {};
    const required = ['first_name', 'last_name', 'gender', 'date_of_birth', 'class_id', 'email', 'guardian_name', 'guardian_phone'];
    const labels = {
      first_name: 'First name',
      last_name: 'Surname',
      gender: 'Gender',
      date_of_birth: 'Date of birth',
      class_id: 'Class applying for',
      email: 'Student email',
      guardian_name: 'Parent/guardian name',
      guardian_phone: 'Parent/guardian phone',
    };
    for (const f of required) {
      if (!str(b[f])) fail(400, `${labels[f]} is required`);
    }
    if (!isValidEmail(b.email)) fail(400, 'Enter a valid student email address');
    if (b.guardian_email && !isValidEmail(b.guardian_email)) fail(400, 'Enter a valid guardian email address');
    if (!isDateStr(b.date_of_birth)) fail(400, 'Date of birth must be a valid date (YYYY-MM-DD)');
    const cls = get('SELECT id, name FROM classes WHERE id = ? AND school_id = ?', [Number(b.class_id), school.id]);
    if (!cls) fail(400, 'Please select a class offered by the school');
    if (get('SELECT id FROM users WHERE email = ?', [str(b.email).toLowerCase()])) {
      fail(409, 'An account already exists with this student email. Please sign in or contact the school.');
    }
    const year = new Date().getFullYear();
    const applicationNo = nextSequence(school.id, `${school.short_name.replace(/[^A-Za-z0-9]/g, '').toUpperCase()}-${year}-`, 'applications', 'application_no');
    const id = insert(
      `INSERT INTO applications (school_id, application_no, first_name, middle_name, last_name, gender, date_of_birth, class_id, class_applying,
        email, phone, guardian_name, guardian_phone, guardian_email, guardian_relationship, address, previous_school, notes, status, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        school.id,
        applicationNo,
        str(b.first_name),
        str(b.middle_name) || null,
        str(b.last_name),
        str(b.gender),
        str(b.date_of_birth),
        cls.id,
        cls.name,
        str(b.email).toLowerCase(),
        str(b.phone) || null,
        str(b.guardian_name),
        str(b.guardian_phone),
        str(b.guardian_email).toLowerCase() || null,
        str(b.guardian_relationship) || null,
        str(b.address) || null,
        str(b.previous_school) || null,
        str(b.notes) || null,
        'pending',
        nowIso(),
      ]
    );
    notifyRole(
      school.id,
      'admin',
      'New student application',
      `${str(b.first_name)} ${str(b.last_name)} applied for ${cls.name} (${applicationNo}). Review it under Applications.`,
      'application'
    );
    res.status(201).json({
      id,
      application_no: applicationNo,
      status: 'pending',
      message: 'Application received. The school will review it and contact you with admission details.',
    });
  });

  app.get('/api/public/schools/:slug/applications/:applicationNo', (req, res) => {
    const school = get('SELECT id, name, short_name FROM schools WHERE slug = ?', [req.params.slug]);
    if (!school) fail(404, 'School not found');
    const appRow = get('SELECT * FROM applications WHERE school_id = ? AND application_no = ?', [school.id, req.params.applicationNo]);
    const contact = str(req.query.contact).toLowerCase();
    if (!appRow || !contact || (contact !== String(appRow.guardian_phone).toLowerCase() && contact !== String(appRow.guardian_email || '').toLowerCase() && contact !== String(appRow.email).toLowerCase())) {
      fail(404, 'No application found for that reference and contact');
    }
    res.json({
      application_no: appRow.application_no,
      student_name: `${appRow.first_name} ${appRow.last_name}`,
      class_applying: appRow.class_applying,
      status: appRow.status,
      submitted_at: appRow.created_at,
      reviewed_at: appRow.reviewed_at,
    });
  });

  app.get('/api/public/demo-accounts', (req, res) => {
    if (process.env.SHOW_DEMO_ACCOUNTS === '0') return res.json({ accounts: [] });
    const accounts = [
      { role: 'Administrator', email: 'admin@hacss.edu', password: 'Admin@1234', name: 'HACSS Admin' },
      { role: 'Teacher', email: 'teacher@hacss.edu', password: 'Teach@1234', name: 'Mr. James Okafor' },
      { role: 'Student', email: 'student@hacss.edu', password: 'Student@1234', name: 'Chidi Okeke' },
      { role: 'Parent', email: 'parent@hacss.edu', password: 'Parent@1234', name: 'Mr. Emeka Okeke' },
      { role: 'Platform Admin', email: 'super@schoolsphere.app', password: 'Platform@1234', name: 'SchoolSphere Admin' },
    ];
    // Only advertise accounts that actually exist in the seeded database.
    const existing = accounts.filter((a) => get('SELECT id FROM users WHERE email = ?', [a.email]));
    res.json({ accounts: existing });
  });

  // ================= AUTH =================
  app.post('/api/auth/login', (req, res) => {
    const { email, password } = req.body || {};
    const key = `${req.ip || 'ip'}:${str(email).toLowerCase()}`;
    const rl = loginLimiter(key);
    if (!rl.allowed) fail(429, 'Too many sign-in attempts. Please wait a few minutes and try again.');
    if (!str(email) || !str(password)) fail(400, 'Email and password are required');
    const user = get('SELECT * FROM users WHERE email = ?', [str(email).toLowerCase()]);
    if (!user || !verifyPassword(password, user.password_hash)) fail(401, 'Invalid email or password');
    if (Number(user.is_active) !== 1) fail(403, 'This account has been deactivated. Contact your school administrator.');

    const token = newToken(32);
    const expires = new Date(Date.now() + SESSION_TTL_DAYS * 24 * 60 * 60 * 1000).toISOString();
    insert('INSERT INTO sessions (token, user_id, expires_at, created_at) VALUES (?,?,?,?)', [token, user.id, expires, nowIso()]);
    // Opportunistic cleanup of expired sessions
    run('DELETE FROM sessions WHERE expires_at < ?', [nowIso()]);
    setSessionCookie(req, res, token, SESSION_TTL_DAYS * 24 * 60 * 60);
    res.json({ user: { id: user.id, email: user.email, full_name: user.full_name, role: user.role, school_id: user.school_id } });
  });

  app.post('/api/auth/logout', (req, res) => {
    if (req.sessionToken) run('DELETE FROM sessions WHERE token = ?', [req.sessionToken]);
    setSessionCookie(req, res, '', 0);
    res.json({ ok: true });
  });

  app.post('/api/auth/change-password', (req, res) => {
    const user = requireAuth(req);
    const { current_password, new_password } = req.body || {};
    if (!str(current_password) || !str(new_password)) fail(400, 'Current and new password are required');
    if (String(new_password).length < 8) fail(400, 'New password must be at least 8 characters');
    const full = get('SELECT * FROM users WHERE id = ?', [user.id]);
    if (!verifyPassword(current_password, full.password_hash)) fail(400, 'Current password is incorrect');
    run('UPDATE users SET password_hash = ? WHERE id = ?', [hashPassword(new_password), user.id]);
    run('DELETE FROM sessions WHERE user_id = ? AND token != ?', [user.id, req.sessionToken]);
    res.json({ ok: true });
  });

  app.get('/api/auth/me', (req, res) => {
    const user = requireAuth(req);
    const school = user.school_id ? schoolRow(user.school_id) : null;
    let student = null;
    let children = [];
    if (user.role === 'student') {
      student = get(
        `SELECT s.id, s.admission_no, s.first_name, s.last_name, s.class_id, c.name AS class_name
         FROM students s LEFT JOIN classes c ON c.id = s.class_id WHERE s.user_id = ? AND s.school_id = ?`,
        [user.id, user.school_id]
      );
    }
    if (user.role === 'parent') {
      children = all(
        `SELECT s.id AS student_id, s.first_name, s.last_name, s.admission_no, c.name AS class_name, pl.relationship
         FROM parent_links pl JOIN students s ON s.id = pl.student_id LEFT JOIN classes c ON c.id = s.class_id
         WHERE pl.parent_user_id = ? AND pl.school_id = ? ORDER BY s.first_name`,
        [user.id, user.school_id]
      );
    }
    const unread = get('SELECT COUNT(*) AS c FROM notifications WHERE user_id = ? AND is_read = 0', [user.id]);
    res.json({ user, school, student, children, unread_notifications: Number(unread.c) });
  });

  // ================= DASHBOARD (role-aware) =================
  app.get('/api/dashboard', (req, res) => {
    const user = requireAuth(req);
    if (user.role === 'super_admin') {
      const schools = get('SELECT COUNT(*) AS c FROM schools');
      const students = get('SELECT COUNT(*) AS c FROM students');
      return res.json({ role: 'super_admin', totals: { schools: Number(schools.c), students: Number(students.c) } });
    }
    const school = schoolRow(user.school_id);
    const unread = Number(get('SELECT COUNT(*) AS c FROM notifications WHERE user_id = ? AND is_read = 0', [user.id]).c);

    if (user.role === 'admin') {
      const count = (sql, p = [user.school_id]) => Number(get(sql, p).c);
      const t = today();
      const att = all(
        'SELECT status, COUNT(*) AS c FROM attendance WHERE school_id = ? AND date = ? GROUP BY status',
        [user.school_id, t]
      );
      const attendanceToday = { present: 0, absent: 0, late: 0, excused: 0, marked: 0 };
      for (const r of att) {
        attendanceToday[r.status] = Number(r.c);
        attendanceToday.marked += Number(r.c);
      }
      attendanceToday.total_students = count("SELECT COUNT(*) AS c FROM students WHERE school_id = ? AND status = 'active'");
      const billed = Number(get('SELECT COALESCE(SUM(amount),0) AS s FROM fee_invoices WHERE school_id = ?', [user.school_id]).s);
      const collected = Number(get('SELECT COALESCE(SUM(amount),0) AS s FROM fee_payments WHERE school_id = ?', [user.school_id]).s);
      return res.json({
        role: 'admin',
        stats: {
          students: count("SELECT COUNT(*) AS c FROM students WHERE school_id = ? AND status = 'active'"),
          teachers: count("SELECT COUNT(*) AS c FROM users WHERE school_id = ? AND role = 'teacher' AND is_active = 1"),
          classes: count('SELECT COUNT(*) AS c FROM classes WHERE school_id = ?'),
          subjects: count('SELECT COUNT(*) AS c FROM subjects WHERE school_id = ?'),
          pending_applications: count("SELECT COUNT(*) AS c FROM applications WHERE school_id = ? AND status = 'pending'"),
        },
        attendance_today: attendanceToday,
        fees: { billed, collected, outstanding: Math.max(0, billed - collected) },
        recent_applications: all(
          `SELECT id, application_no, first_name, last_name, class_applying, status, created_at FROM applications
           WHERE school_id = ? ORDER BY id DESC LIMIT 5`,
          [user.school_id]
        ),
        recent_payments: all(
          `SELECT p.id, p.amount, p.method, p.paid_at, s.first_name, s.last_name, i.title
           FROM fee_payments p JOIN students s ON s.id = p.student_id JOIN fee_invoices i ON i.id = p.invoice_id
           WHERE p.school_id = ? ORDER BY p.id DESC LIMIT 5`,
          [user.school_id]
        ),
        announcements: all(
          'SELECT id, title, body, audience, author_name, created_at FROM announcements WHERE school_id = ? ORDER BY id DESC LIMIT 3',
          [user.school_id]
        ),
        unread_notifications: unread,
      });
    }

    if (user.role === 'teacher') {
      const classes = teacherClassIds(user.id, user.school_id);
      const assignments = all(
        `SELECT ta.id, ta.class_id, ta.subject_id, c.name AS class_name, sub.name AS subject_name,
                (SELECT COUNT(*) FROM students st WHERE st.class_id = ta.class_id AND st.school_id = ta.school_id AND st.status = 'active') AS students
         FROM teacher_assignments ta JOIN classes c ON c.id = ta.class_id JOIN subjects sub ON sub.id = ta.subject_id
         WHERE ta.teacher_id = ? AND ta.school_id = ? ORDER BY c.id, sub.name`,
        [user.id, user.school_id]
      );
      const formClasses = all('SELECT id AS class_id, name AS class_name FROM classes WHERE school_id = ? AND form_teacher_id = ?', [user.school_id, user.id]);
      const t = today();
      const attendanceToday = classes.length
        ? all(
            `SELECT c.id AS class_id, c.name AS class_name,
                    (SELECT COUNT(*) FROM attendance a JOIN students st ON st.id = a.student_id
                      WHERE a.class_id = c.id AND a.date = ? AND st.status = 'active') AS marked,
                    (SELECT COUNT(*) FROM students st WHERE st.class_id = c.id AND st.status = 'active') AS total
             FROM classes c WHERE c.school_id = ? AND c.id IN (${classes.map(() => '?').join(',')})`,
            [t, user.school_id, ...classes]
          )
        : [];
      return res.json({
        role: 'teacher',
        assignments,
        form_classes: formClasses,
        attendance_today: attendanceToday,
        announcements: all(
          "SELECT id, title, body, audience, author_name, created_at FROM announcements WHERE school_id = ? AND audience IN ('all','teachers') ORDER BY id DESC LIMIT 3",
          [user.school_id]
        ),
        unread_notifications: unread,
      });
    }

    if (user.role === 'student') {
      const st = get('SELECT id FROM students WHERE user_id = ? AND school_id = ?', [user.id, user.school_id]);
      if (!st) fail(404, 'Student record not linked to this account');
      const snap = getStudentSnapshot(user.school_id, st.id);
      return res.json({
        role: 'student',
        student_id: st.id,
        profile: snap.profile,
        attendance: snap.attendance.summary,
        latest_results: snap.results[0] || null,
        fees: snap.fees.totals,
        announcements: all(
          "SELECT id, title, body, audience, author_name, created_at FROM announcements WHERE school_id = ? AND audience IN ('all','students') ORDER BY id DESC LIMIT 3",
          [user.school_id]
        ),
        unread_notifications: unread,
      });
    }

    // parent
    const children = all(
      `SELECT s.id AS student_id, s.first_name, s.last_name, s.admission_no, c.name AS class_name, pl.relationship
       FROM parent_links pl JOIN students s ON s.id = pl.student_id LEFT JOIN classes c ON c.id = s.class_id
       WHERE pl.parent_user_id = ? AND pl.school_id = ? ORDER BY s.first_name`,
      [user.id, user.school_id]
    );
    const childSummaries = children.map((c) => {
      const snap = getStudentSnapshot(user.school_id, c.student_id);
      return {
        ...c,
        attendance_rate: snap.attendance.summary.rate,
        latest_average: snap.results[0] ? snap.results[0].average : null,
        fee_balance: snap.fees.totals.balance,
        fee_billed: snap.fees.totals.billed,
        fee_paid: snap.fees.totals.paid,
      };
    });
    return res.json({
      role: 'parent',
      children: childSummaries,
      announcements: all(
        "SELECT id, title, body, audience, author_name, created_at FROM announcements WHERE school_id = ? AND audience IN ('all','parents') ORDER BY id DESC LIMIT 3",
        [user.school_id]
      ),
      unread_notifications: unread,
    });
  });

  // ================= ADMIN =================
  app.get('/api/admin/applications', (req, res) => {
    const user = requireSchoolUser(req, ['admin']);
    const status = str(req.query.status);
    const rows = status
      ? all('SELECT * FROM applications WHERE school_id = ? AND status = ? ORDER BY id DESC', [user.school_id, status])
      : all('SELECT * FROM applications WHERE school_id = ? ORDER BY id DESC', [user.school_id]);
    res.json({ applications: rows });
  });

  app.post('/api/admin/applications/:id/approve', (req, res) => {
    const user = requireSchoolUser(req, ['admin']);
    const appRow = get('SELECT * FROM applications WHERE id = ? AND school_id = ?', [Number(req.params.id), user.school_id]);
    if (!appRow) fail(404, 'Application not found');
    if (appRow.status !== 'pending') fail(400, `Application has already been ${appRow.status}`);
    const school = get('SELECT * FROM schools WHERE id = ?', [user.school_id]);
    const b = req.body || {};
    if (b.password && String(b.password).length < 8) fail(400, 'Student password must be at least 8 characters');
    if (b.parent_password && String(b.parent_password).length < 8) fail(400, 'Parent password must be at least 8 characters');
    if (get('SELECT id FROM users WHERE email = ?', [appRow.email])) fail(409, `An account already exists for ${appRow.email}`);

    const admissionNo = str(b.admission_no) || nextSequence(user.school_id, `${school.short_name.replace(/[^A-Za-z0-9]/g, '').toUpperCase()}/${new Date().getFullYear()}/`, 'students', 'admission_no');
    if (get('SELECT id FROM students WHERE school_id = ? AND admission_no = ?', [user.school_id, admissionNo])) {
      fail(409, 'That admission number is already in use');
    }
    const created = createStudentAccount(school, {
      admissionNo,
      password: b.password || null,
      first_name: appRow.first_name,
      middle_name: appRow.middle_name,
      last_name: appRow.last_name,
      gender: appRow.gender,
      date_of_birth: appRow.date_of_birth,
      class_id: appRow.class_id,
      guardian_name: appRow.guardian_name,
      guardian_phone: appRow.guardian_phone,
      guardian_email: appRow.guardian_email,
      address: appRow.address,
      previous_school: appRow.previous_school,
      email: appRow.email,
      phone: appRow.phone,
    });
    run('UPDATE applications SET status = ?, reviewed_by = ?, reviewed_at = ?, student_id = ? WHERE id = ?', [
      'approved',
      user.id,
      nowIso(),
      created.studentId,
      appRow.id,
    ]);

    let parentCredentials = null;
    if (b.create_parent_account && appRow.guardian_email) {
      const gEmail = appRow.guardian_email.toLowerCase();
      let parentUser = get('SELECT id, full_name FROM users WHERE email = ?', [gEmail]);
      if (!parentUser) {
        const pass = b.parent_password && String(b.parent_password).length >= 8 ? b.parent_password : newPassword('Parent');
        const pid = insert(
          'INSERT INTO users (school_id, email, password_hash, full_name, role, phone, created_at) VALUES (?,?,?,?,?,?,?)',
          [user.school_id, gEmail, hashPassword(pass), appRow.guardian_name, 'parent', appRow.guardian_phone, nowIso()]
        );
        parentUser = { id: pid, full_name: appRow.guardian_name };
        parentCredentials = { email: gEmail, password: pass };
      }
      if (!get('SELECT id FROM parent_links WHERE parent_user_id = ? AND student_id = ?', [parentUser.id, created.studentId])) {
        insert('INSERT INTO parent_links (school_id, parent_user_id, student_id, relationship, created_at) VALUES (?,?,?,?,?)', [
          user.school_id,
          parentUser.id,
          created.studentId,
          appRow.guardian_relationship || 'Guardian',
          nowIso(),
        ]);
      }
    }

    notify(
      user.school_id,
      created.userId,
      'Welcome to ' + school.name,
      `Your admission has been approved. Admission number: ${admissionNo}. Sign in with ${appRow.email} to view your records.`,
      'admission'
    );
    res.json({
      student_id: created.studentId,
      admission_no: admissionNo,
      credentials: { email: appRow.email, password: created.password },
      parent_credentials: parentCredentials,
    });
  });

  app.post('/api/admin/applications/:id/reject', (req, res) => {
    const user = requireSchoolUser(req, ['admin']);
    const appRow = get('SELECT * FROM applications WHERE id = ? AND school_id = ?', [Number(req.params.id), user.school_id]);
    if (!appRow) fail(404, 'Application not found');
    if (appRow.status !== 'pending') fail(400, `Application has already been ${appRow.status}`);
    run('UPDATE applications SET status = ?, rejection_reason = ?, reviewed_by = ?, reviewed_at = ? WHERE id = ?', [
      'rejected',
      str((req.body || {}).reason) || null,
      user.id,
      nowIso(),
      appRow.id,
    ]);
    res.json({ ok: true });
  });

  app.get('/api/admin/students', (req, res) => {
    const user = requireSchoolUser(req, ['admin']);
    const classId = num(req.query.class_id);
    const q = str(req.query.search);
    let sql = `SELECT s.id, s.admission_no, s.first_name, s.middle_name, s.last_name, s.gender, s.date_of_birth, s.class_id, s.status,
                      c.name AS class_name, u.email AS account_email, s.guardian_name, s.guardian_phone,
                      COALESCE((SELECT SUM(i.amount) FROM fee_invoices i WHERE i.student_id = s.id), 0) AS billed,
                      COALESCE((SELECT SUM(p.amount) FROM fee_payments p JOIN fee_invoices i ON i.id = p.invoice_id WHERE i.student_id = s.id), 0) AS paid
               FROM students s LEFT JOIN classes c ON c.id = s.class_id LEFT JOIN users u ON u.id = s.user_id
               WHERE s.school_id = ?`;
    const params = [user.school_id];
    if (!Number.isNaN(classId)) {
      sql += ' AND s.class_id = ?';
      params.push(classId);
    }
    if (q) {
      sql += ' AND (s.first_name LIKE ? OR s.last_name LIKE ? OR s.admission_no LIKE ? OR s.middle_name LIKE ?)';
      const like = `%${q}%`;
      params.push(like, like, like, like);
    }
    sql += ' ORDER BY c.id, s.last_name, s.first_name LIMIT 500';
    const students = all(sql, params).map((s) => ({ ...s, balance: Math.max(0, Number(s.billed) - Number(s.paid)) }));
    res.json({ students });
  });

  app.post('/api/admin/students', (req, res) => {
    const user = requireSchoolUser(req, ['admin']);
    const school = get('SELECT * FROM schools WHERE id = ?', [user.school_id]);
    const b = req.body || {};
    for (const f of ['first_name', 'last_name']) if (!str(b[f])) fail(400, 'First name and surname are required');
    if (b.email && !isValidEmail(b.email)) fail(400, 'Enter a valid email address');
    if (b.class_id) assertClassInSchool(user.school_id, Number(b.class_id));
    if (b.password && String(b.password).length < 8) fail(400, 'Student password must be at least 8 characters');
    const admissionNo =
      str(b.admission_no) ||
      nextSequence(user.school_id, `${school.short_name.replace(/[^A-Za-z0-9]/g, '').toUpperCase()}/${new Date().getFullYear()}/`, 'students', 'admission_no');
    if (get('SELECT id FROM students WHERE school_id = ? AND admission_no = ?', [user.school_id, admissionNo])) {
      fail(409, 'That admission number is already in use');
    }
    const created = createStudentAccount(school, { ...b, admission_no: admissionNo, admissionNo, password: b.password || null });
    res.status(201).json({
      student_id: created.studentId,
      admission_no: admissionNo,
      credentials: created.password ? { email: str(b.email).toLowerCase(), password: created.password } : null,
    });
  });

  app.get('/api/admin/students/:id', (req, res) => {
    const user = requireSchoolUser(req, ['admin']);
    res.json(getStudentSnapshot(user.school_id, Number(req.params.id)));
  });

  app.put('/api/admin/students/:id', (req, res) => {
    const user = requireSchoolUser(req, ['admin']);
    const student = get('SELECT * FROM students WHERE id = ? AND school_id = ?', [Number(req.params.id), user.school_id]);
    if (!student) fail(404, 'Student not found');
    const b = req.body || {};
    if (b.class_id) assertClassInSchool(user.school_id, Number(b.class_id));
    const fields = {
      first_name: str(b.first_name) || student.first_name,
      middle_name: str(b.middle_name) || null,
      last_name: str(b.last_name) || student.last_name,
      gender: str(b.gender) || student.gender,
      date_of_birth: isDateStr(b.date_of_birth) ? b.date_of_birth : student.date_of_birth,
      class_id: b.class_id ? Number(b.class_id) : student.class_id,
      guardian_name: str(b.guardian_name) || student.guardian_name,
      guardian_phone: str(b.guardian_phone) || student.guardian_phone,
      guardian_email: str(b.guardian_email) || student.guardian_email,
      address: str(b.address) || student.address,
      status: ['active', 'graduated', 'withdrawn'].includes(b.status) ? b.status : student.status,
    };
    run(
      `UPDATE students SET first_name = ?, middle_name = ?, last_name = ?, gender = ?, date_of_birth = ?, class_id = ?,
        guardian_name = ?, guardian_phone = ?, guardian_email = ?, address = ?, status = ? WHERE id = ? AND school_id = ?`,
      [
        fields.first_name,
        fields.middle_name,
        fields.last_name,
        fields.gender,
        fields.date_of_birth,
        fields.class_id,
        fields.guardian_name,
        fields.guardian_phone,
        fields.guardian_email,
        fields.address,
        fields.status,
        student.id,
        user.school_id,
      ]
    );
    res.json({ ok: true });
  });

  app.post('/api/admin/students/:id/parent', (req, res) => {
    const user = requireSchoolUser(req, ['admin']);
    const student = get('SELECT * FROM students WHERE id = ? AND school_id = ?', [Number(req.params.id), user.school_id]);
    if (!student) fail(404, 'Student not found');
    const b = req.body || {};
    const email = str(b.email).toLowerCase();
    if (!isValidEmail(email)) fail(400, 'Enter a valid parent email address');
    if (b.password && String(b.password).length < 8) fail(400, 'Parent password must be at least 8 characters');
    let parentUser = get('SELECT id, full_name FROM users WHERE email = ?', [email]);
    let credentials = null;
    if (parentUser) {
      if (parentUser.school_id !== undefined) {
        const pu = get('SELECT school_id, role FROM users WHERE id = ?', [parentUser.id]);
        if (pu.role !== 'parent' || pu.school_id !== user.school_id) fail(409, 'That email belongs to a different account');
      }
    } else {
      const pass = b.password && String(b.password).length >= 8 ? b.password : newPassword('Parent');
      const pid = insert(
        'INSERT INTO users (school_id, email, password_hash, full_name, role, phone, created_at) VALUES (?,?,?,?,?,?,?)',
        [user.school_id, email, hashPassword(pass), str(b.full_name) || `Parent of ${student.first_name}`, 'parent', str(b.phone) || null, nowIso()]
      );
      parentUser = { id: pid, full_name: str(b.full_name) };
      credentials = { email, password: pass };
    }
    if (!get('SELECT id FROM parent_links WHERE parent_user_id = ? AND student_id = ?', [parentUser.id, student.id])) {
      insert('INSERT INTO parent_links (school_id, parent_user_id, student_id, relationship, created_at) VALUES (?,?,?,?,?)', [
        user.school_id,
        parentUser.id,
        student.id,
        str(b.relationship) || 'Guardian',
        nowIso(),
      ]);
    }
    res.status(201).json({ ok: true, credentials });
  });

  app.get('/api/admin/teachers', (req, res) => {
    const user = requireSchoolUser(req, ['admin']);
    const teachers = all(
      `SELECT u.id, u.full_name, u.email, u.phone, u.is_active, u.created_at,
              (SELECT COUNT(*) FROM teacher_assignments ta WHERE ta.teacher_id = u.id) AS assignments
       FROM users u WHERE u.school_id = ? AND u.role = 'teacher' ORDER BY u.full_name`,
      [user.school_id]
    );
    res.json({ teachers });
  });

  app.post('/api/admin/teachers', (req, res) => {
    const user = requireSchoolUser(req, ['admin']);
    const b = req.body || {};
    if (!str(b.full_name)) fail(400, 'Full name is required');
    const email = str(b.email).toLowerCase();
    if (!isValidEmail(email)) fail(400, 'Enter a valid email address');
    if (b.password && String(b.password).length < 8) fail(400, 'Password must be at least 8 characters');
    if (get('SELECT id FROM users WHERE email = ?', [email])) fail(409, 'An account already exists for that email');
    const pass = b.password && String(b.password).length >= 8 ? b.password : newPassword('Teacher');
    const id = insert(
      'INSERT INTO users (school_id, email, password_hash, full_name, role, phone, created_at) VALUES (?,?,?,?,?,?,?)',
      [user.school_id, email, hashPassword(pass), str(b.full_name), 'teacher', str(b.phone) || null, nowIso()]
    );
    notify(user.school_id, id, 'Welcome to SchoolSphere', 'Your teacher account is ready. You can mark attendance and enter results for your assigned classes.', 'welcome');
    res.status(201).json({ teacher_id: id, credentials: { email, password: pass } });
  });

  app.put('/api/admin/teachers/:id', (req, res) => {
    const user = requireSchoolUser(req, ['admin']);
    const teacher = get("SELECT * FROM users WHERE id = ? AND school_id = ? AND role = 'teacher'", [Number(req.params.id), user.school_id]);
    if (!teacher) fail(404, 'Teacher not found');
    const b = req.body || {};
    run('UPDATE users SET full_name = ?, phone = ?, is_active = ? WHERE id = ? AND school_id = ?', [
      str(b.full_name) || teacher.full_name,
      str(b.phone) || teacher.phone,
      b.is_active === undefined ? teacher.is_active : b.is_active ? 1 : 0,
      teacher.id,
      user.school_id,
    ]);
    res.json({ ok: true });
  });

  app.get('/api/admin/classes', (req, res) => {
    const user = requireSchoolUser(req, ['admin', 'teacher']);
    const classes = all(
      `SELECT c.id, c.name, c.level, c.form_teacher_id, u.full_name AS form_teacher,
              (SELECT COUNT(*) FROM students s WHERE s.class_id = c.id AND s.status = 'active') AS students
       FROM classes c LEFT JOIN users u ON u.id = c.form_teacher_id
       WHERE c.school_id = ? ORDER BY c.id`,
      [user.school_id]
    );
    res.json({ classes });
  });

  app.post('/api/admin/classes', (req, res) => {
    const user = requireSchoolUser(req, ['admin']);
    const b = req.body || {};
    const name = str(b.name);
    if (!name) fail(400, 'Class name is required');
    if (get('SELECT id FROM classes WHERE school_id = ? AND name = ?', [user.school_id, name])) fail(409, 'A class with that name already exists');
    let formTeacher = null;
    if (b.form_teacher_id) {
      formTeacher = get("SELECT id FROM users WHERE id = ? AND school_id = ? AND role = 'teacher'", [Number(b.form_teacher_id), user.school_id]);
      if (!formTeacher) fail(400, 'Form teacher not found in this school');
    }
    const id = insert('INSERT INTO classes (school_id, name, level, form_teacher_id, created_at) VALUES (?,?,?,?,?)', [
      user.school_id,
      name,
      str(b.level) || null,
      formTeacher ? formTeacher.id : null,
      nowIso(),
    ]);
    res.status(201).json({ class_id: id });
  });

  app.get('/api/admin/subjects', (req, res) => {
    const user = requireSchoolUser(req, ['admin', 'teacher']);
    const subjects = all('SELECT id, name, code FROM subjects WHERE school_id = ? ORDER BY name', [user.school_id]);
    res.json({ subjects });
  });

  app.post('/api/admin/subjects', (req, res) => {
    const user = requireSchoolUser(req, ['admin']);
    const b = req.body || {};
    const name = str(b.name);
    if (!name) fail(400, 'Subject name is required');
    if (get('SELECT id FROM subjects WHERE school_id = ? AND name = ?', [user.school_id, name])) fail(409, 'That subject already exists');
    const id = insert('INSERT INTO subjects (school_id, name, code, created_at) VALUES (?,?,?,?)', [
      user.school_id,
      name,
      str(b.code).toUpperCase() || null,
      nowIso(),
    ]);
    res.status(201).json({ subject_id: id });
  });

  app.get('/api/admin/assignments', (req, res) => {
    const user = requireSchoolUser(req, ['admin']);
    const assignments = all(
      `SELECT ta.id, ta.teacher_id, ta.class_id, ta.subject_id, u.full_name AS teacher_name, c.name AS class_name, sub.name AS subject_name
       FROM teacher_assignments ta JOIN users u ON u.id = ta.teacher_id JOIN classes c ON c.id = ta.class_id JOIN subjects sub ON sub.id = ta.subject_id
       WHERE ta.school_id = ? ORDER BY c.id, sub.name`,
      [user.school_id]
    );
    res.json({ assignments });
  });

  app.post('/api/admin/assignments', (req, res) => {
    const user = requireSchoolUser(req, ['admin']);
    const b = req.body || {};
    const teacher = get("SELECT id FROM users WHERE id = ? AND school_id = ? AND role = 'teacher'", [Number(b.teacher_id), user.school_id]);
    if (!teacher) fail(400, 'Select a teacher from this school');
    const cls = assertClassInSchool(user.school_id, Number(b.class_id));
    const subj = get('SELECT id FROM subjects WHERE id = ? AND school_id = ?', [Number(b.subject_id), user.school_id]);
    if (!subj) fail(400, 'Select a subject from this school');
    if (get('SELECT id FROM teacher_assignments WHERE teacher_id = ? AND class_id = ? AND subject_id = ?', [teacher.id, cls.id, subj.id])) {
      fail(409, 'That teacher is already assigned to this class and subject');
    }
    const id = insert('INSERT INTO teacher_assignments (school_id, teacher_id, class_id, subject_id, created_at) VALUES (?,?,?,?,?)', [
      user.school_id,
      teacher.id,
      cls.id,
      subj.id,
      nowIso(),
    ]);
    res.status(201).json({ assignment_id: id });
  });

  app.delete('/api/admin/assignments/:id', (req, res) => {
    const user = requireSchoolUser(req, ['admin']);
    const row = get('SELECT id FROM teacher_assignments WHERE id = ? AND school_id = ?', [Number(req.params.id), user.school_id]);
    if (!row) fail(404, 'Assignment not found');
    run('DELETE FROM teacher_assignments WHERE id = ? AND school_id = ?', [row.id, user.school_id]);
    res.json({ ok: true });
  });

  // ---------- Attendance ----------
  app.get('/api/attendance/roster', (req, res) => {
    const user = requireSchoolUser(req, ['admin', 'teacher']);
    const classId = num(req.query.class_id);
    const date = isDateStr(str(req.query.date)) ? str(req.query.date) : today();
    if (Number.isNaN(classId)) fail(400, 'Class is required');
    const cls = assertClassInSchool(user.school_id, classId);
    if (user.role === 'teacher' && !teacherClassIds(user.id, user.school_id).includes(classId)) {
      fail(403, 'You are not assigned to this class');
    }
    const students = all(
      `SELECT s.id AS student_id, s.admission_no, s.first_name, s.last_name, a.status, a.note
       FROM students s LEFT JOIN attendance a ON a.student_id = s.id AND a.date = ?
       WHERE s.school_id = ? AND s.class_id = ? AND s.status = 'active' ORDER BY s.last_name, s.first_name`,
      [date, user.school_id, classId]
    );
    const summary = { present: 0, absent: 0, late: 0, excused: 0, unmarked: 0 };
    for (const s of students) {
      if (s.status) summary[s.status] += 1;
      else summary.unmarked += 1;
    }
    res.json({ class_id: classId, class_name: cls.name, date, students, summary });
  });

  app.post('/api/attendance', (req, res) => {
    const user = requireSchoolUser(req, ['admin', 'teacher']);
    const b = req.body || {};
    const classId = Number(b.class_id);
    const date = str(b.date);
    if (!isDateStr(date)) fail(400, 'A valid attendance date is required');
    if (date > today()) fail(400, 'Attendance cannot be marked for a future date');
    const cls = assertClassInSchool(user.school_id, classId);
    if (user.role === 'teacher' && !teacherClassIds(user.id, user.school_id).includes(classId)) {
      fail(403, 'You are not assigned to this class');
    }
    const records = Array.isArray(b.records) ? b.records : [];
    if (!records.length) fail(400, 'No attendance records supplied');
    const allowed = ['present', 'absent', 'late', 'excused'];
    const roster = new Map(all("SELECT id FROM students WHERE school_id = ? AND class_id = ? AND status = 'active'", [user.school_id, classId]).map((r) => [r.id, true]));
    for (const rec of records) {
      if (!roster.has(Number(rec.student_id))) fail(400, 'One of the students does not belong to this class');
      if (!allowed.includes(rec.status)) fail(400, `Invalid attendance status: ${rec.status}`);
    }
    for (const rec of records) {
      run(
        `INSERT INTO attendance (school_id, student_id, class_id, date, status, note, marked_by, created_at)
         VALUES (?,?,?,?,?,?,?,?)
         ON CONFLICT(student_id, date) DO UPDATE SET status = excluded.status, note = excluded.note, marked_by = excluded.marked_by, class_id = excluded.class_id`,
        [user.school_id, Number(rec.student_id), classId, date, rec.status, str(rec.note) || null, user.id, nowIso()]
      );
    }
    const summary = all('SELECT status, COUNT(*) AS c FROM attendance WHERE school_id = ? AND class_id = ? AND date = ? GROUP BY status', [
      user.school_id,
      classId,
      date,
    ]).reduce((acc, r) => ({ ...acc, [r.status]: Number(r.c) }), {});
    res.json({ ok: true, class_name: cls.name, date, marked: records.length, summary });
  });

  // ---------- Results ----------
  app.get('/api/results/roster', (req, res) => {
    const user = requireSchoolUser(req, ['admin', 'teacher']);
    const classId = num(req.query.class_id);
    const subjectId = num(req.query.subject_id);
    const examTitle = str(req.query.exam_title) || 'First Term Examination';
    const term = str(req.query.term) || 'First Term';
    const academicYear = str(req.query.academic_year) || '2026/2027';
    if (Number.isNaN(classId) || Number.isNaN(subjectId)) fail(400, 'Class and subject are required');
    const cls = assertClassInSchool(user.school_id, classId);
    const subject = get('SELECT id, name FROM subjects WHERE id = ? AND school_id = ?', [subjectId, user.school_id]);
    if (!subject) fail(404, 'Subject not found');
    if (user.role === 'teacher') {
      const ok = get('SELECT id FROM teacher_assignments WHERE teacher_id = ? AND class_id = ? AND subject_id = ? AND school_id = ?', [user.id, classId, subjectId, user.school_id]);
      if (!ok) fail(403, 'You are not assigned to teach this subject in this class');
    }
    const students = all(
      `SELECT s.id AS student_id, s.admission_no, s.first_name, s.last_name, r.score, r.max_score, r.grade
       FROM students s LEFT JOIN results r ON r.student_id = s.id AND r.subject_id = ? AND r.exam_title = ? AND r.term = ? AND r.academic_year = ?
       WHERE s.school_id = ? AND s.class_id = ? AND s.status = 'active' ORDER BY s.last_name, s.first_name`,
      [subjectId, examTitle, term, academicYear, user.school_id, classId]
    );
    res.json({
      class_id: classId,
      class_name: cls.name,
      subject_id: subjectId,
      subject_name: subject.name,
      exam_title: examTitle,
      term,
      academic_year: academicYear,
      students,
    });
  });

  app.post('/api/results', (req, res) => {
    const user = requireSchoolUser(req, ['admin', 'teacher']);
    const b = req.body || {};
    const classId = Number(b.class_id);
    const subjectId = Number(b.subject_id);
    const examTitle = str(b.exam_title);
    const term = str(b.term);
    const academicYear = str(b.academic_year);
    if (!examTitle || !term || !academicYear) fail(400, 'Exam title, term and academic year are required');
    const cls = assertClassInSchool(user.school_id, classId);
    const subject = get('SELECT id, name FROM subjects WHERE id = ? AND school_id = ?', [subjectId, user.school_id]);
    if (!subject) fail(400, 'Subject not found in this school');
    if (user.role === 'teacher') {
      const ok = get('SELECT id FROM teacher_assignments WHERE teacher_id = ? AND class_id = ? AND subject_id = ? AND school_id = ?', [user.id, classId, subjectId, user.school_id]);
      if (!ok) fail(403, 'You are not assigned to teach this subject in this class');
    }
    const entries = Array.isArray(b.entries) ? b.entries : [];
    if (!entries.length) fail(400, 'No scores supplied');
    const roster = new Map(all("SELECT id FROM students WHERE school_id = ? AND class_id = ? AND status = 'active'", [user.school_id, classId]).map((r) => [r.id, true]));
    for (const e of entries) {
      if (!roster.has(Number(e.student_id))) fail(400, 'One of the students does not belong to this class');
      const max = e.max_score === undefined || e.max_score === '' ? 100 : Number(e.max_score);
      const score = Number(e.score);
      if (!Number.isFinite(max) || max <= 0 || max > 1000) fail(400, 'Max score must be between 1 and 1000');
      if (!Number.isFinite(score) || score < 0 || score > max) fail(400, `Score must be between 0 and ${max}`);
    }
    for (const e of entries) {
      const max = e.max_score === undefined || e.max_score === '' ? 100 : Number(e.max_score);
      const score = Number(e.score);
      const { grade } = gradeFor(score, max);
      run(
        `INSERT INTO results (school_id, student_id, subject_id, class_id, exam_title, term, academic_year, score, max_score, grade, entered_by, created_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?)
         ON CONFLICT(student_id, subject_id, exam_title, term, academic_year)
         DO UPDATE SET score = excluded.score, max_score = excluded.max_score, grade = excluded.grade, class_id = excluded.class_id, entered_by = excluded.entered_by`,
        [user.school_id, Number(e.student_id), subjectId, classId, examTitle, term, academicYear, score, max, grade, user.id, nowIso()]
      );
    }
    res.json({ ok: true, class_name: cls.name, subject_name: subject.name, saved: entries.length });
  });

  app.get('/api/results/broadsheet', (req, res) => {
    const user = requireSchoolUser(req, ['admin', 'teacher']);
    const classId = num(req.query.class_id);
    const examTitle = str(req.query.exam_title) || 'First Term Examination';
    const term = str(req.query.term) || 'First Term';
    const academicYear = str(req.query.academic_year) || '2026/2027';
    if (Number.isNaN(classId)) fail(400, 'Class is required');
    const cls = assertClassInSchool(user.school_id, classId);
    if (user.role === 'teacher' && !teacherClassIds(user.id, user.school_id).includes(classId)) {
      fail(403, 'You are not assigned to this class');
    }
    const subjects = all(
      `SELECT DISTINCT sub.id, sub.name FROM results r JOIN subjects sub ON sub.id = r.subject_id
       WHERE r.school_id = ? AND r.class_id = ? AND r.exam_title = ? AND r.term = ? AND r.academic_year = ? ORDER BY sub.name`,
      [user.school_id, classId, examTitle, term, academicYear]
    );
    const rows = all(
      `SELECT r.student_id, r.subject_id, r.score, r.max_score, r.grade, s.first_name, s.last_name, s.admission_no
       FROM results r JOIN students s ON s.id = r.student_id
       WHERE r.school_id = ? AND r.class_id = ? AND r.exam_title = ? AND r.term = ? AND r.academic_year = ?`,
      [user.school_id, classId, examTitle, term, academicYear]
    );
    const byStudent = new Map();
    for (const r of rows) {
      if (!byStudent.has(r.student_id)) {
        byStudent.set(r.student_id, { student_id: r.student_id, name: `${r.first_name} ${r.last_name}`, admission_no: r.admission_no, scores: {}, total: 0, max_total: 0 });
      }
      const st = byStudent.get(r.student_id);
      st.scores[r.subject_id] = { score: r.score, max_score: r.max_score, grade: r.grade };
      st.total += Number(r.score);
      st.max_total += Number(r.max_score);
    }
    const students = [...byStudent.values()].map((s) => {
      const average = s.max_total ? Math.round((s.total / s.max_total) * 1000) / 10 : 0;
      return { ...s, average, grade: gradeFor(average, 100).grade };
    });
    students.sort((a, b) => b.average - a.average);
    students.forEach((s, i) => {
      s.position = i + 1;
    });
    res.json({ class_id: classId, class_name: cls.name, exam_title: examTitle, term, academic_year: academicYear, subjects, students });
  });

  // ---------- Fees ----------
  app.get('/api/admin/fees', (req, res) => {
    const user = requireSchoolUser(req, ['admin']);
    const q = str(req.query.search);
    let sql = `SELECT i.id, i.title, i.term, i.academic_year, i.amount, i.due_date, i.created_at, i.student_id,
                      s.first_name, s.last_name, s.admission_no, c.name AS class_name,
                      COALESCE((SELECT SUM(p.amount) FROM fee_payments p WHERE p.invoice_id = i.id), 0) AS paid
               FROM fee_invoices i JOIN students s ON s.id = i.student_id LEFT JOIN classes c ON c.id = s.class_id
               WHERE i.school_id = ?`;
    const params = [user.school_id];
    if (q) {
      sql += ' AND (s.first_name LIKE ? OR s.last_name LIKE ? OR s.admission_no LIKE ? OR i.title LIKE ?)';
      const like = `%${q}%`;
      params.push(like, like, like, like);
    }
    sql += ' ORDER BY i.id DESC LIMIT 500';
    const invoices = all(sql, params).map((i) => {
      const paid = Number(i.paid);
      return { ...i, amount: Number(i.amount), paid, balance: Math.max(0, Number(i.amount) - paid), status: invoiceStatus(Number(i.amount), paid) };
    });
    const payments = all(
      `SELECT p.id, p.invoice_id, p.amount, p.method, p.reference, p.paid_at, s.first_name, s.last_name, i.title
       FROM fee_payments p JOIN students s ON s.id = p.student_id JOIN fee_invoices i ON i.id = p.invoice_id
       WHERE p.school_id = ? ORDER BY p.id DESC LIMIT 100`,
      [user.school_id]
    );
    const billed = invoices.reduce((s, i) => s + i.amount, 0);
    const paid = invoices.reduce((s, i) => s + i.paid, 0);
    res.json({ invoices, payments, totals: { billed, paid, outstanding: Math.max(0, billed - paid) } });
  });

  app.post('/api/admin/fees/invoices', (req, res) => {
    const user = requireSchoolUser(req, ['admin']);
    const b = req.body || {};
    const student = get('SELECT id FROM students WHERE id = ? AND school_id = ?', [Number(b.student_id), user.school_id]);
    if (!student) fail(400, 'Select a student from this school');
    if (!str(b.title)) fail(400, 'Fee title is required');
    const amount = num(b.amount);
    if (!Number.isFinite(amount) || amount <= 0) fail(400, 'Amount must be greater than zero');
    const id = insert(
      'INSERT INTO fee_invoices (school_id, student_id, title, term, academic_year, amount, due_date, status, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
      [user.school_id, student.id, str(b.title), str(b.term) || null, str(b.academic_year) || null, amount, isDateStr(str(b.due_date)) ? str(b.due_date) : null, 'unpaid', user.id, nowIso()]
    );
    const linked = all(
      `SELECT u.id FROM parent_links pl JOIN users u ON u.id = pl.parent_user_id WHERE pl.student_id = ? AND pl.school_id = ?`,
      [student.id, user.school_id]
    );
    const s = get('SELECT user_id, first_name, last_name FROM students WHERE id = ?', [student.id]);
    for (const u of [s.user_id, ...linked.map((l) => l.id)]) {
      notify(user.school_id, u, 'New fee invoice', `${str(b.title)} of ₦${amount.toLocaleString()} has been added to ${s.first_name} ${s.last_name}'s account.`, 'fees');
    }
    res.status(201).json({ invoice_id: id });
  });

  app.post('/api/admin/fees/invoices/bulk', (req, res) => {
    const user = requireSchoolUser(req, ['admin']);
    const b = req.body || {};
    const cls = assertClassInSchool(user.school_id, Number(b.class_id));
    if (!str(b.title)) fail(400, 'Fee title is required');
    const amount = num(b.amount);
    if (!Number.isFinite(amount) || amount <= 0) fail(400, 'Amount must be greater than zero');
    const roster = all("SELECT id, user_id, first_name, last_name FROM students WHERE school_id = ? AND class_id = ? AND status = 'active'", [user.school_id, cls.id]);
    if (!roster.length) fail(400, 'This class has no active students');
    let created = 0;
    for (const s of roster) {
      const dupe = get('SELECT id FROM fee_invoices WHERE school_id = ? AND student_id = ? AND title = ? AND term IS ? AND academic_year IS ?', [
        user.school_id,
        s.id,
        str(b.title),
        str(b.term) || null,
        str(b.academic_year) || null,
      ]);
      if (dupe) continue;
      insert(
        'INSERT INTO fee_invoices (school_id, student_id, title, term, academic_year, amount, due_date, status, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
        [user.school_id, s.id, str(b.title), str(b.term) || null, str(b.academic_year) || null, amount, isDateStr(str(b.due_date)) ? str(b.due_date) : null, 'unpaid', user.id, nowIso()]
      );
      created += 1;
      notify(user.school_id, s.user_id, 'New fee invoice', `${str(b.title)} of ₦${amount.toLocaleString()} has been added to your account.`, 'fees');
    }
    const linked = all(
      `SELECT DISTINCT pl.parent_user_id AS id FROM parent_links pl JOIN students s ON s.id = pl.student_id WHERE s.class_id = ? AND pl.school_id = ?`,
      [cls.id, user.school_id]
    );
    for (const p of linked) notify(user.school_id, p.id, 'New fee invoice', `${str(b.title)} of ₦${amount.toLocaleString()} has been added for your child in ${cls.name}.`, 'fees');
    res.status(201).json({ created, skipped: roster.length - created, class_name: cls.name });
  });

  app.post('/api/admin/fees/payments', (req, res) => {
    const user = requireSchoolUser(req, ['admin']);
    const b = req.body || {};
    const invoice = get('SELECT * FROM fee_invoices WHERE id = ? AND school_id = ?', [Number(b.invoice_id), user.school_id]);
    if (!invoice) fail(404, 'Invoice not found');
    const amount = num(b.amount);
    if (!Number.isFinite(amount) || amount <= 0) fail(400, 'Payment amount must be greater than zero');
    const paidRow = get('SELECT COALESCE(SUM(amount),0) AS paid FROM fee_payments WHERE invoice_id = ?', [invoice.id]);
    const balance = Number(invoice.amount) - Number(paidRow.paid);
    if (amount > balance + 0.01) fail(400, `Payment exceeds the outstanding balance of ₦${balance.toLocaleString()}`);
    const paidAt = isDateStr(str(b.paid_at)) ? str(b.paid_at) : nowIso();
    insert('INSERT INTO fee_payments (school_id, invoice_id, student_id, amount, method, reference, paid_at, recorded_by, created_at) VALUES (?,?,?,?,?,?,?,?,?)', [
      user.school_id,
      invoice.id,
      invoice.student_id,
      amount,
      str(b.method) || 'cash',
      str(b.reference) || null,
      paidAt,
      user.id,
      nowIso(),
    ]);
    const totalPaid = Number(paidRow.paid) + amount;
    const status = invoiceStatus(Number(invoice.amount), totalPaid);
    run('UPDATE fee_invoices SET status = ? WHERE id = ?', [status, invoice.id]);
    const s = get('SELECT user_id, first_name, last_name FROM students WHERE id = ?', [invoice.student_id]);
    const linked = all('SELECT parent_user_id AS id FROM parent_links WHERE student_id = ? AND school_id = ?', [invoice.student_id, user.school_id]);
    const body = `A payment of ₦${amount.toLocaleString()} was received for ${s.first_name} ${s.last_name} (${invoice.title}). Outstanding balance: ₦${Math.max(0, Number(invoice.amount) - totalPaid).toLocaleString()}.`;
    for (const u of [s.user_id, ...linked.map((l) => l.id)]) notify(user.school_id, u, 'Fee payment recorded', body, 'fees');
    res.status(201).json({ ok: true, status, paid: totalPaid, balance: Math.max(0, Number(invoice.amount) - totalPaid) });
  });

  // ---------- Announcements & notifications ----------
  app.get('/api/announcements', (req, res) => {
    const user = requireSchoolUser(req);
    const audienceFilter = {
      admin: null,
      teacher: "('all','teachers')",
      student: "('all','students')",
      parent: "('all','parents')",
    }[user.role];
    const rows = audienceFilter
      ? all(`SELECT * FROM announcements WHERE school_id = ? AND audience IN ${audienceFilter} ORDER BY id DESC LIMIT 100`, [user.school_id])
      : all('SELECT * FROM announcements WHERE school_id = ? ORDER BY id DESC LIMIT 100', [user.school_id]);
    res.json({ announcements: rows });
  });

  app.post('/api/announcements', (req, res) => {
    const user = requireSchoolUser(req, ['admin']);
    const b = req.body || {};
    const title = str(b.title);
    const body = str(b.body);
    const audience = ['all', 'teachers', 'students', 'parents'].includes(b.audience) ? b.audience : 'all';
    if (!title || !body) fail(400, 'Title and message are required');
    const id = insert('INSERT INTO announcements (school_id, title, body, audience, author_id, author_name, created_at) VALUES (?,?,?,?,?,?,?)', [
      user.school_id,
      title,
      body,
      audience,
      user.id,
      user.full_name,
      nowIso(),
    ]);
    const roles = audience === 'all' ? ['teacher', 'student', 'parent'] : [audience.replace(/s$/, '')];
    const recipients = all(
      `SELECT id FROM users WHERE school_id = ? AND is_active = 1 AND role IN (${roles.map(() => '?').join(',')}) AND id != ?`,
      [user.school_id, ...roles, user.id]
    );
    for (const r of recipients) notify(user.school_id, r.id, `Announcement: ${title}`, body.slice(0, 280), 'announcement');
    res.status(201).json({ announcement_id: id, notified: recipients.length });
  });

  app.delete('/api/announcements/:id', (req, res) => {
    const user = requireSchoolUser(req, ['admin']);
    const row = get('SELECT id FROM announcements WHERE id = ? AND school_id = ?', [Number(req.params.id), user.school_id]);
    if (!row) fail(404, 'Announcement not found');
    run('DELETE FROM announcements WHERE id = ? AND school_id = ?', [row.id, user.school_id]);
    res.json({ ok: true });
  });

  app.get('/api/notifications', (req, res) => {
    const user = requireAuth(req);
    const items = all('SELECT id, title, body, category, is_read, created_at FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 100', [user.id]);
    const unread = items.filter((n) => !Number(n.is_read)).length;
    res.json({ notifications: items, unread });
  });

  app.post('/api/notifications/read', (req, res) => {
    const user = requireAuth(req);
    const id = Number((req.body || {}).id);
    if (id) run('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?', [id, user.id]);
    else run('UPDATE notifications SET is_read = 1 WHERE user_id = ?', [user.id]);
    res.json({ ok: true });
  });

  // ================= TEACHER =================
  app.get('/api/teacher/classes', (req, res) => {
    const user = requireSchoolUser(req, ['teacher']);
    const assignments = all(
      `SELECT ta.id, ta.class_id, ta.subject_id, c.name AS class_name, sub.name AS subject_name,
              (SELECT COUNT(*) FROM students st WHERE st.class_id = ta.class_id AND st.school_id = ta.school_id AND st.status = 'active') AS students
       FROM teacher_assignments ta JOIN classes c ON c.id = ta.class_id JOIN subjects sub ON sub.id = ta.subject_id
       WHERE ta.teacher_id = ? AND ta.school_id = ? ORDER BY c.id, sub.name`,
      [user.id, user.school_id]
    );
    const formClasses = all('SELECT id AS class_id, name AS class_name FROM classes WHERE school_id = ? AND form_teacher_id = ?', [user.school_id, user.id]);
    res.json({ assignments, form_classes: formClasses });
  });

  app.get('/api/teacher/class-students', (req, res) => {
    const user = requireSchoolUser(req, ['admin', 'teacher']);
    const classId = num(req.query.class_id);
    if (Number.isNaN(classId)) fail(400, 'Class is required');
    const cls = assertClassInSchool(user.school_id, classId);
    if (user.role === 'teacher' && !teacherClassIds(user.id, user.school_id).includes(classId)) fail(403, 'You are not assigned to this class');
    const students = all(
      `SELECT s.id AS student_id, s.admission_no, s.first_name, s.last_name, s.gender,
              COALESCE((SELECT ROUND(AVG(CASE WHEN a.status IN ('present','late') THEN 100.0 ELSE 0 END)) FROM attendance a WHERE a.student_id = s.id), NULL) AS attendance_rate
       FROM students s WHERE s.school_id = ? AND s.class_id = ? AND s.status = 'active' ORDER BY s.last_name, s.first_name`,
      [user.school_id, classId]
    );
    res.json({ class_id: classId, class_name: cls.name, students });
  });

  // ================= RECORDS (student & parent + staff) =================
  function assertCanViewStudent(req, studentId) {
    const user = requireAuth(req);
    const student = get('SELECT * FROM students WHERE id = ? AND school_id = ?', [studentId, user.school_id]);
    if (!student || !user.school_id) fail(404, 'Student not found');
    if (user.role === 'admin') return student;
    if (user.role === 'teacher') {
      if (student.class_id && teacherClassIds(user.id, user.school_id).includes(student.class_id)) return student;
      fail(403, 'You are not assigned to this student\'s class');
    }
    if (user.role === 'student') {
      if (student.user_id === user.id) return student;
      fail(403, 'You can only view your own records');
    }
    if (user.role === 'parent') {
      const link = get('SELECT id FROM parent_links WHERE parent_user_id = ? AND student_id = ? AND school_id = ?', [user.id, student.id, user.school_id]);
      if (link) return student;
      fail(403, 'You can only view records for your linked children');
    }
    fail(403, 'Not permitted');
  }

  app.get('/api/records/:studentId', (req, res) => {
    const user = requireAuth(req);
    if (!user.school_id) fail(403, 'Not available for this account');
    const student = assertCanViewStudent(req, Number(req.params.studentId));
    res.json(getStudentSnapshot(user.school_id, student.id));
  });

  // ================= PLATFORM (multi-school) =================
  app.get('/api/platform/schools', (req, res) => {
    requireRole('super_admin')(req);
    const schools = all(
      `SELECT sc.id, sc.name, sc.slug, sc.short_name, sc.motto, sc.address, sc.phone, sc.email, sc.primary_color, sc.created_at,
              (SELECT COUNT(*) FROM students st WHERE st.school_id = sc.id AND st.status = 'active') AS students,
              (SELECT COUNT(*) FROM users u WHERE u.school_id = sc.id AND u.role = 'teacher' AND u.is_active = 1) AS teachers,
              (SELECT COUNT(*) FROM users u WHERE u.school_id = sc.id AND u.role = 'admin' AND u.is_active = 1) AS admins,
              (SELECT COUNT(*) FROM classes c WHERE c.school_id = sc.id) AS classes,
              (SELECT COUNT(*) FROM applications a WHERE a.school_id = sc.id AND a.status = 'pending') AS pending_applications,
              (SELECT COALESCE(SUM(p.amount),0) FROM fee_payments p WHERE p.school_id = sc.id) AS fees_collected
       FROM schools sc ORDER BY sc.id`
    );
    res.json({ schools });
  });

  app.post('/api/platform/schools', (req, res) => {
    requireRole('super_admin')(req);
    const b = req.body || {};
    const name = str(b.name);
    const slug = str(b.slug).toLowerCase();
    if (!name) fail(400, 'School name is required');
    if (!/^[a-z0-9-]{2,40}$/.test(slug)) fail(400, 'School slug must be 2-40 characters: lowercase letters, numbers and hyphens');
    if (get('SELECT id FROM schools WHERE slug = ?', [slug])) fail(409, 'A school with that slug already exists');
    const adminEmail = str(b.admin_email).toLowerCase();
    if (!isValidEmail(adminEmail)) fail(400, 'A valid administrator email is required');
    if (!str(b.admin_name)) fail(400, 'Administrator full name is required');
    if (get('SELECT id FROM users WHERE email = ?', [adminEmail])) fail(409, 'An account already exists for that administrator email');
    if (b.admin_password && String(b.admin_password).length < 8) fail(400, 'Administrator password must be at least 8 characters');
    const shortName = str(b.short_name) || name.split(/\s+/).map((w) => w[0]).join('').slice(0, 6).toUpperCase();
    const schoolId = insert(
      'INSERT INTO schools (name, slug, short_name, motto, address, phone, email, primary_color, created_at) VALUES (?,?,?,?,?,?,?,?,?)',
      [name, slug, shortName, str(b.motto) || null, str(b.address) || null, str(b.phone) || null, str(b.email) || null, str(b.primary_color) || '#1d4ed8', nowIso()]
    );
    const classNames = ['JSS 1A', 'JSS 2A', 'JSS 3A', 'SSS 1A', 'SSS 2A', 'SSS 3A'];
    for (const cn of classNames) insert('INSERT INTO classes (school_id, name, level, created_at) VALUES (?,?,?,?)', [schoolId, cn, cn.replace('A', '').replace('  ', ' '), nowIso()]);
    const subjectDefs = [
      ['Mathematics', 'MTH'],
      ['English Language', 'ENG'],
      ['Basic Science', 'BSC'],
      ['Civic Education', 'CIV'],
      ['Computer Studies', 'CMP'],
      ['Biology', 'BIO'],
      ['Chemistry', 'CHE'],
      ['Physics', 'PHY'],
    ];
    for (const [sn, code] of subjectDefs) insert('INSERT INTO subjects (school_id, name, code, created_at) VALUES (?,?,?,?)', [schoolId, sn, code, nowIso()]);
    const adminPassword = b.admin_password && String(b.admin_password).length >= 8 ? b.admin_password : newPassword('Admin');
    insert('INSERT INTO users (school_id, email, password_hash, full_name, role, phone, created_at) VALUES (?,?,?,?,?,?,?)', [
      schoolId,
      adminEmail,
      hashPassword(adminPassword),
      str(b.admin_name),
      'admin',
      str(b.admin_phone) || null,
      nowIso(),
    ]);
    res.status(201).json({ school_id: schoolId, slug, admin_credentials: { email: adminEmail, password: adminPassword } });
  });

  app.post('/api/platform/schools/:id/admins', (req, res) => {
    requireRole('super_admin')(req);
    const school = get('SELECT id, name FROM schools WHERE id = ?', [Number(req.params.id)]);
    if (!school) fail(404, 'School not found');
    const b = req.body || {};
    const email = str(b.email).toLowerCase();
    if (!isValidEmail(email)) fail(400, 'Enter a valid email address');
    if (!str(b.full_name)) fail(400, 'Full name is required');
    if (get('SELECT id FROM users WHERE email = ?', [email])) fail(409, 'An account already exists for that email');
    if (b.password && String(b.password).length < 8) fail(400, 'Password must be at least 8 characters');
    const pass = b.password && String(b.password).length >= 8 ? b.password : newPassword('Admin');
    insert('INSERT INTO users (school_id, email, password_hash, full_name, role, phone, created_at) VALUES (?,?,?,?,?,?,?)', [
      school.id,
      email,
      hashPassword(pass),
      str(b.full_name),
      'admin',
      str(b.phone) || null,
      nowIso(),
    ]);
    res.status(201).json({ credentials: { email, password: pass } });
  });

  // ---------- Fallback for unknown API routes ----------
  app.use('/api', (req, res) => {
    res.status(404).json({ error: 'Endpoint not found' });
  });

  // ---------- Static SPA ----------
  if (fs.existsSync(DIST_DIR)) {
    app.use(express.static(DIST_DIR, { index: false, maxAge: '1h' }));
    app.use((req, res, next) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') return next();
      const indexFile = path.join(DIST_DIR, 'index.html');
      if (fs.existsSync(indexFile)) return res.sendFile(indexFile);
      next();
    });
  } else {
    app.get('/', (req, res) => res.send('SchoolSphere API is running. Build the client with "npm run build".'));
  }

  // ---------- Error handler ----------
  app.use((err, req, res, _next) => {
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
    if (err && err.type === 'entity.too.large') return res.status(413).json({ error: 'Request is too large' });
    if (err instanceof SyntaxError && err.status === 400) return res.status(400).json({ error: 'Invalid JSON body' });
    console.error('Unhandled error:', err);
    res.status(500).json({ error: 'Something went wrong on the server' });
  });

  return app;
}
