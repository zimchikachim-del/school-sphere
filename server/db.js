import initSqlJs from 'sql.js';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { hashPassword } from './security.js';

const require = createRequire(import.meta.url);

const DATA_DIR = process.env.DATA_DIR || path.resolve(process.cwd(), 'data');
export const DB_FILE = process.env.DB_PATH || path.join(DATA_DIR, 'schoolsphere.sqlite');

let SQLDB = null;
let dirty = false;

function normParams(params) {
  return (params || []).map((p) => {
    if (p === undefined) return null;
    if (typeof p === 'boolean') return p ? 1 : 0;
    return p;
  });
}

export function all(sql, params = []) {
  const stmt = SQLDB.prepare(sql);
  try {
    stmt.bind(normParams(params));
    const rows = [];
    while (stmt.step()) rows.push(stmt.getAsObject());
    return rows;
  } finally {
    stmt.free();
  }
}

export function get(sql, params = []) {
  const rows = all(sql, params);
  return rows.length ? rows[0] : null;
}

export function run(sql, params = []) {
  SQLDB.run(sql, normParams(params));
  dirty = true;
}

export function insert(sql, params = []) {
  run(sql, params);
  const row = get('SELECT last_insert_rowid() AS id');
  return row ? row.id : null;
}

export function persist(force = false) {
  if (!dirty && !force) return;
  const dir = path.dirname(DB_FILE);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = `${DB_FILE}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, Buffer.from(SQLDB.export()));
  fs.renameSync(tmp, DB_FILE);
  dirty = false;
}

export function isDirty() {
  return dirty;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS schools (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  short_name TEXT NOT NULL,
  motto TEXT,
  address TEXT,
  phone TEXT,
  email TEXT,
  primary_color TEXT DEFAULT '#1d4ed8',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  school_id INTEGER REFERENCES schools(id) ON DELETE CASCADE,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  full_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('super_admin','admin','teacher','student','parent')),
  phone TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS classes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  level TEXT,
  form_teacher_id INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL,
  UNIQUE (school_id, name)
);

CREATE TABLE IF NOT EXISTS subjects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  code TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (school_id, name)
);

CREATE TABLE IF NOT EXISTS students (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  user_id INTEGER UNIQUE REFERENCES users(id) ON DELETE SET NULL,
  admission_no TEXT NOT NULL,
  first_name TEXT NOT NULL,
  middle_name TEXT,
  last_name TEXT NOT NULL,
  gender TEXT,
  date_of_birth TEXT,
  class_id INTEGER REFERENCES classes(id) ON DELETE SET NULL,
  guardian_name TEXT,
  guardian_phone TEXT,
  guardian_email TEXT,
  address TEXT,
  previous_school TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','graduated','withdrawn')),
  created_at TEXT NOT NULL,
  UNIQUE (school_id, admission_no)
);

CREATE TABLE IF NOT EXISTS teacher_assignments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  teacher_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  subject_id INTEGER NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  UNIQUE (teacher_id, class_id, subject_id)
);

CREATE TABLE IF NOT EXISTS parent_links (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  parent_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  relationship TEXT DEFAULT 'Parent',
  created_at TEXT NOT NULL,
  UNIQUE (parent_user_id, student_id)
);

CREATE TABLE IF NOT EXISTS applications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  application_no TEXT NOT NULL,
  first_name TEXT NOT NULL,
  middle_name TEXT,
  last_name TEXT NOT NULL,
  gender TEXT,
  date_of_birth TEXT,
  class_id INTEGER REFERENCES classes(id) ON DELETE SET NULL,
  class_applying TEXT,
  email TEXT NOT NULL,
  phone TEXT,
  guardian_name TEXT NOT NULL,
  guardian_phone TEXT NOT NULL,
  guardian_email TEXT,
  guardian_relationship TEXT,
  address TEXT,
  previous_school TEXT,
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  rejection_reason TEXT,
  reviewed_by INTEGER,
  reviewed_at TEXT,
  student_id INTEGER,
  created_at TEXT NOT NULL,
  UNIQUE (school_id, application_no)
);

CREATE TABLE IF NOT EXISTS attendance (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  class_id INTEGER,
  date TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('present','absent','late','excused')),
  note TEXT,
  marked_by INTEGER,
  created_at TEXT NOT NULL,
  UNIQUE (student_id, date)
);

CREATE TABLE IF NOT EXISTS results (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  subject_id INTEGER NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  class_id INTEGER,
  exam_title TEXT NOT NULL,
  term TEXT NOT NULL,
  academic_year TEXT NOT NULL,
  score REAL NOT NULL,
  max_score REAL NOT NULL DEFAULT 100,
  grade TEXT,
  entered_by INTEGER,
  created_at TEXT NOT NULL,
  UNIQUE (student_id, subject_id, exam_title, term, academic_year)
);

CREATE TABLE IF NOT EXISTS fee_invoices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  term TEXT,
  academic_year TEXT,
  amount REAL NOT NULL,
  due_date TEXT,
  status TEXT NOT NULL DEFAULT 'unpaid' CHECK (status IN ('unpaid','partial','paid')),
  created_by INTEGER,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS fee_payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  invoice_id INTEGER NOT NULL REFERENCES fee_invoices(id) ON DELETE CASCADE,
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  amount REAL NOT NULL,
  method TEXT DEFAULT 'cash',
  reference TEXT,
  paid_at TEXT NOT NULL,
  recorded_by INTEGER,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS announcements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  audience TEXT NOT NULL DEFAULT 'all' CHECK (audience IN ('all','teachers','students','parents')),
  author_id INTEGER,
  author_name TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  school_id INTEGER REFERENCES schools(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  body TEXT,
  category TEXT DEFAULT 'general',
  is_read INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_students_school ON students(school_id, class_id);
CREATE INDEX IF NOT EXISTS idx_attendance_student ON attendance(school_id, student_id, date);
CREATE INDEX IF NOT EXISTS idx_results_student ON results(school_id, student_id);
CREATE INDEX IF NOT EXISTS idx_invoices_student ON fee_invoices(school_id, student_id);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, is_read);
`;

export function gradeFor(score, maxScore = 100) {
  const pct = maxScore > 0 ? (Number(score) / Number(maxScore)) * 100 : 0;
  if (pct >= 75) return { grade: 'A1', remark: 'Excellent' };
  if (pct >= 70) return { grade: 'B2', remark: 'Very Good' };
  if (pct >= 65) return { grade: 'B3', remark: 'Good' };
  if (pct >= 60) return { grade: 'C4', remark: 'Credit' };
  if (pct >= 55) return { grade: 'C5', remark: 'Credit' };
  if (pct >= 50) return { grade: 'C6', remark: 'Credit' };
  if (pct >= 45) return { grade: 'D7', remark: 'Pass' };
  if (pct >= 40) return { grade: 'E8', remark: 'Pass' };
  return { grade: 'F9', remark: 'Fail' };
}

export function invoiceStatus(amount, paid) {
  if (paid <= 0) return 'unpaid';
  if (paid + 0.005 >= amount) return 'paid';
  return 'partial';
}

export function notify(schoolId, userId, title, body, category = 'general') {
  if (!userId) return;
  insert(
    'INSERT INTO notifications (school_id, user_id, title, body, category, created_at) VALUES (?,?,?,?,?,?)',
    [schoolId, userId, title, body, category, new Date().toISOString()]
  );
}

export function notifyRole(schoolId, role, title, body, category = 'general') {
  const users = all('SELECT id FROM users WHERE school_id = ? AND role = ? AND is_active = 1', [schoolId, role]);
  for (const u of users) notify(schoolId, u.id, title, body, category);
}

export async function initDb() {
  if (SQLDB) return;
  const wasmPath = require.resolve('sql.js/dist/sql-wasm.wasm');
  const SQL = await initSqlJs({ locateFile: () => wasmPath });

  let existing = null;
  if (fs.existsSync(DB_FILE)) {
    try {
      existing = fs.readFileSync(DB_FILE);
    } catch {
      existing = null;
    }
  }
  SQLDB = existing && existing.length ? new SQL.Database(existing) : new SQL.Database();
  SQLDB.exec('PRAGMA foreign_keys = ON;');
  SQLDB.exec(SCHEMA);

  const hasSchools = get('SELECT COUNT(*) AS c FROM schools');
  if (!hasSchools || Number(hasSchools.c) === 0) {
    seedHacss();
    persist(true);
  }
}

function iso(d) {
  return d.toISOString();
}

function dateOnly(d) {
  return d.toISOString().slice(0, 10);
}

/** Seed the platform with Holy Angels Comprehensive Secondary School and demo data. */
export function seedHacss() {
  const now = new Date();
  const nowIso = iso(now);
  const schoolId = insert(
    `INSERT INTO schools (name, slug, short_name, motto, address, phone, email, primary_color, created_at)
     VALUES (?,?,?,?,?,?,?,?,?)`,
    [
      'Holy Angels Comprehensive Secondary School',
      'hacss',
      'HACSS',
      'Knowledge, Integrity, Service',
      '12 Angel Avenue, Independence Layout, Enugu, Nigeria',
      '+234 803 555 0180',
      'info@hacss.edu.ng',
      '#1d4ed8',
      nowIso,
    ]
  );

  // Platform super admin
  insert(
    'INSERT INTO users (school_id, email, password_hash, full_name, role, created_at) VALUES (?,?,?,?,?,?)',
    [null, 'super@schoolsphere.app', hashPassword('Platform@1234'), 'SchoolSphere Platform Admin', 'super_admin', nowIso]
  );

  // School admin, teachers
  const adminId = insert(
    'INSERT INTO users (school_id, email, password_hash, full_name, role, phone, created_at) VALUES (?,?,?,?,?,?,?)',
    [schoolId, 'admin@hacss.edu', hashPassword('Admin@1234'), 'Mrs. Grace Nwankwo', 'admin', '+234 803 555 0181', nowIso]
  );
  const teacher1 = insert(
    'INSERT INTO users (school_id, email, password_hash, full_name, role, phone, created_at) VALUES (?,?,?,?,?,?,?)',
    [schoolId, 'teacher@hacss.edu', hashPassword('Teach@1234'), 'Mr. James Okafor', 'teacher', '+234 803 555 0182', nowIso]
  );
  const teacher2 = insert(
    'INSERT INTO users (school_id, email, password_hash, full_name, role, phone, created_at) VALUES (?,?,?,?,?,?,?)',
    [schoolId, 'teacher2@hacss.edu', hashPassword('Teach@1234'), 'Mrs. Aisha Bello', 'teacher', '+234 803 555 0183', nowIso]
  );

  // Classes
  const classDefs = [
    ['JSS 1A', 'Junior Secondary 1', null],
    ['JSS 2A', 'Junior Secondary 2', null],
    ['JSS 3A', 'Junior Secondary 3', null],
    ['SSS 1A', 'Senior Secondary 1', null],
    ['SSS 2A', 'Senior Secondary 2', teacher1],
    ['SSS 3A', 'Senior Secondary 3', null],
  ];
  const classes = {};
  for (const [name, level, formTeacher] of classDefs) {
    classes[name] = insert(
      'INSERT INTO classes (school_id, name, level, form_teacher_id, created_at) VALUES (?,?,?,?,?)',
      [schoolId, name, level, formTeacher, nowIso]
    );
  }

  // Subjects
  const subjectDefs = [
    ['Mathematics', 'MTH'],
    ['English Language', 'ENG'],
    ['Basic Science', 'BSC'],
    ['Biology', 'BIO'],
    ['Chemistry', 'CHE'],
    ['Physics', 'PHY'],
    ['Economics', 'ECO'],
    ['Government', 'GOV'],
    ['Civic Education', 'CIV'],
    ['Computer Studies', 'CMP'],
  ];
  const subjects = {};
  for (const [name, code] of subjectDefs) {
    subjects[name] = insert('INSERT INTO subjects (school_id, name, code, created_at) VALUES (?,?,?,?)', [
      schoolId,
      name,
      code,
      nowIso,
    ]);
  }

  // Teacher assignments
  const assignments = [
    [teacher1, 'SSS 2A', 'Mathematics'],
    [teacher1, 'SSS 2A', 'Physics'],
    [teacher1, 'SSS 1A', 'Mathematics'],
    [teacher1, 'JSS 2A', 'Mathematics'],
    [teacher1, 'JSS 1A', 'Mathematics'],
    [teacher2, 'SSS 2A', 'English Language'],
    [teacher2, 'SSS 2A', 'Civic Education'],
    [teacher2, 'SSS 1A', 'English Language'],
    [teacher2, 'JSS 2A', 'English Language'],
    [teacher2, 'JSS 1A', 'English Language'],
  ];
  for (const [t, cls, subj] of assignments) {
    insert(
      'INSERT INTO teacher_assignments (school_id, teacher_id, class_id, subject_id, created_at) VALUES (?,?,?,?,?)',
      [schoolId, t, classes[cls], subjects[subj], nowIso]
    );
  }

  // Students: [first, middle, last, gender, dob, className, email, admissionSeq]
  const studentDefs = [
    ['Chidi', 'Emeka', 'Okeke', 'Male', '2010-03-14', 'SSS 2A', 'student@hacss.edu', 1],
    ['Ngozi', 'Ifeoma', 'Eze', 'Female', '2010-07-22', 'SSS 2A', 'ngozi.eze@hacss.edu', 2],
    ['Ibrahim', 'Tunde', 'Musa', 'Male', '2009-11-02', 'SSS 2A', 'ibrahim.musa@hacss.edu', 3],
    ['Funmilayo', 'Adeola', 'Adeyemi', 'Female', '2010-01-19', 'SSS 2A', 'funmilayo.adeyemi@hacss.edu', 4],
    ['Tunde', 'Kolawole', 'Bakare', 'Male', '2011-05-09', 'SSS 1A', 'tunde.bakare@hacss.edu', 5],
    ['Chioma', 'Nkechi', 'Nwosu', 'Female', '2011-09-27', 'SSS 1A', 'chioma.nwosu@hacss.edu', 6],
    ['Ada', 'Chiamaka', 'Okeke', 'Female', '2014-04-06', 'JSS 1A', 'ada.okeke@hacss.edu', 7],
    ['David', 'Kwame', 'Osei', 'Male', '2014-08-30', 'JSS 1A', 'david.osei@hacss.edu', 8],
    ['Zainab', 'Hauwa', 'Bello', 'Female', '2013-12-11', 'JSS 2A', 'zainab.bello@hacss.edu', 9],
    ['Samuel', 'Emmanuel', 'Johnson', 'Male', '2013-06-17', 'JSS 2A', 'samuel.johnson@hacss.edu', 10],
  ];

  const studentIds = {};
  const studentUsers = {};
  for (const [first, middle, last, gender, dob, cls, email, seq] of studentDefs) {
    const userId = insert(
      'INSERT INTO users (school_id, email, password_hash, full_name, role, created_at) VALUES (?,?,?,?,?,?)',
      [schoolId, email, hashPassword('Student@1234'), `${first} ${last}`, 'student', nowIso]
    );
    const admissionNo = `HACSS/2026/${String(seq).padStart(4, '0')}`;
    const studentId = insert(
      `INSERT INTO students (school_id, user_id, admission_no, first_name, middle_name, last_name, gender, date_of_birth, class_id,
        guardian_name, guardian_phone, guardian_email, address, status, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        schoolId,
        userId,
        admissionNo,
        first,
        middle,
        last,
        gender,
        dob,
        classes[cls],
        seq <= 2 || seq === 7 ? 'Mr. Emeka Okeke' : `Guardian of ${first} ${last}`,
        seq <= 2 || seq === 7 ? '+234 803 555 0190' : `+234 803 555 01${String(40 + seq)}`,
        seq <= 2 || seq === 7 ? 'parent@hacss.edu' : null,
        `${first === 'Chidi' || first === 'Ada' ? '18 Ubiaja Street, Enugu' : 'Enugu, Nigeria'}`,
        'active',
        nowIso,
      ]
    );
    studentIds[email] = studentId;
    studentUsers[email] = userId;
  }

  // Parent account linked to Chidi and Ada
  const parentId = insert(
    'INSERT INTO users (school_id, email, password_hash, full_name, role, phone, created_at) VALUES (?,?,?,?,?,?,?)',
    [schoolId, 'parent@hacss.edu', hashPassword('Parent@1234'), 'Mr. Emeka Okeke', 'parent', '+234 803 555 0190', nowIso]
  );
  insert(
    'INSERT INTO parent_links (school_id, parent_user_id, student_id, relationship, created_at) VALUES (?,?,?,?,?)',
    [schoolId, parentId, studentIds['student@hacss.edu'], 'Father', nowIso]
  );
  insert(
    'INSERT INTO parent_links (school_id, parent_user_id, student_id, relationship, created_at) VALUES (?,?,?,?,?)',
    [schoolId, parentId, studentIds['ada.okeke@hacss.edu'], 'Father', nowIso]
  );

  // Attendance for the past 10 weekdays (today intentionally left unmarked for the demo teacher)
  const attendanceDays = [];
  const cursor = new Date(now);
  while (attendanceDays.length < 10) {
    cursor.setDate(cursor.getDate() - 1);
    const dow = cursor.getDay();
    if (dow !== 0 && dow !== 6) attendanceDays.push(dateOnly(cursor));
  }
  let ai = 0;
  for (const studentId of Object.values(studentIds)) {
    for (let d = 0; d < attendanceDays.length; d++) {
      const seed = (ai * 7 + d * 13) % 23;
      const status = seed === 0 ? 'absent' : seed === 1 || seed === 2 ? 'late' : seed === 3 ? 'excused' : 'present';
      const clsRow = get('SELECT class_id FROM students WHERE id = ?', [studentId]);
      insert(
        'INSERT INTO attendance (school_id, student_id, class_id, date, status, marked_by, created_at) VALUES (?,?,?,?,?,?,?)',
        [schoolId, studentId, clsRow.class_id, attendanceDays[d], status, teacher1, nowIso]
      );
    }
    ai += 1;
  }

  // Results: First Term Examination 2026/2027 for every assignment
  const examTitle = 'First Term Examination';
  const term = 'First Term';
  const academicYear = '2026/2027';
  for (const [t, clsName, subjName] of assignments) {
    const clsId = classes[clsName];
    const subjId = subjects[subjName];
    const roster = all('SELECT id FROM students WHERE school_id = ? AND class_id = ? ORDER BY id', [schoolId, clsId]);
    roster.forEach((s, si) => {
      const score = 45 + ((s.id * 13 + subjId * 17) % 50);
      const { grade } = gradeFor(score, 100);
      insert(
        `INSERT INTO results (school_id, student_id, subject_id, class_id, exam_title, term, academic_year, score, max_score, grade, entered_by, created_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
        [schoolId, s.id, subjId, clsId, examTitle, term, academicYear, score, 100, grade, t, nowIso]
      );
    });
  }

  // Fee invoices + payments
  const dueDate = '2026-10-15';
  for (const [email, studentId] of Object.entries(studentIds)) {
    const clsRow = get(
      'SELECT c.name AS class_name FROM students s JOIN classes c ON c.id = s.class_id WHERE s.id = ?',
      [studentId]
    );
    const isSenior = String(clsRow.class_name).startsWith('SSS');
    const tuition = isSenior ? 95000 : 85000;
    const invTuition = insert(
      'INSERT INTO fee_invoices (school_id, student_id, title, term, academic_year, amount, due_date, status, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
      [schoolId, studentId, 'First Term Tuition', term, academicYear, tuition, dueDate, 'unpaid', adminId, nowIso]
    );
    const invLevy = insert(
      'INSERT INTO fee_invoices (school_id, student_id, title, term, academic_year, amount, due_date, status, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
      [schoolId, studentId, 'PTA Development Levy', term, academicYear, 5000, dueDate, 'unpaid', adminId, nowIso]
    );

    if (email === 'student@hacss.edu') {
      // Partial payment
      insert(
        'INSERT INTO fee_payments (school_id, invoice_id, student_id, amount, method, reference, paid_at, recorded_by, created_at) VALUES (?,?,?,?,?,?,?,?,?)',
        [schoolId, invTuition, studentId, 50000, 'bank_transfer', 'TRX-HACSS-1001', nowIso, adminId, nowIso]
      );
      run('UPDATE fee_invoices SET status = ? WHERE id = ?', ['partial', invTuition]);
    } else if (email === 'ngozi.eze@hacss.edu' || email === 'ada.okeke@hacss.edu') {
      insert(
        'INSERT INTO fee_payments (school_id, invoice_id, student_id, amount, method, reference, paid_at, recorded_by, created_at) VALUES (?,?,?,?,?,?,?,?,?)',
        [schoolId, invTuition, studentId, tuition, 'bank_transfer', `TRX-HACSS-${1000 + studentId}`, nowIso, adminId, nowIso]
      );
      run('UPDATE fee_invoices SET status = ? WHERE id = ?', ['paid', invTuition]);
      insert(
        'INSERT INTO fee_payments (school_id, invoice_id, student_id, amount, method, reference, paid_at, recorded_by, created_at) VALUES (?,?,?,?,?,?,?,?,?)',
        [schoolId, invLevy, studentId, 5000, 'cash', `RCPT-HACSS-${2000 + studentId}`, nowIso, adminId, nowIso]
      );
      run('UPDATE fee_invoices SET status = ? WHERE id = ?', ['paid', invLevy]);
    }
  }

  // Pending online applications for the admin to review
  insert(
    `INSERT INTO applications (school_id, application_no, first_name, middle_name, last_name, gender, date_of_birth, class_id, class_applying,
       email, phone, guardian_name, guardian_phone, guardian_email, guardian_relationship, address, previous_school, notes, status, created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      schoolId,
      'HACSS-2026-0001',
      'Grace',
      'Ada',
      'Uche',
      'Female',
      '2011-02-25',
      classes['SSS 1A'],
      'SSS 1A',
      'grace.uche@example.com',
      '+234 803 555 0201',
      'Mrs. Ngozi Uche',
      '+234 803 555 0202',
      'ngozi.uche@example.com',
      'Mother',
      '7 Ogui Road, Enugu',
      'St. Mary\'s College, Enugu',
      'Excellent result in Junior WAEC.',
      'pending',
      nowIso,
    ]
  );
  insert(
    `INSERT INTO applications (school_id, application_no, first_name, middle_name, last_name, gender, date_of_birth, class_id, class_applying,
       email, phone, guardian_name, guardian_phone, guardian_email, guardian_relationship, address, previous_school, notes, status, created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      schoolId,
      'HACSS-2026-0002',
      'Peter',
      '',
      'Nnamdi',
      'Male',
      '2014-10-12',
      classes['JSS 1A'],
      'JSS 1A',
      'peter.nnamdi@example.com',
      '+234 803 555 0203',
      'Mr. Chuka Nnamdi',
      '+234 803 555 0204',
      'chuka.nnamdi@example.com',
      'Father',
      '22 Trans-Ekulu, Enugu',
      'Angel Primary School',
      '',
      'pending',
      nowIso,
    ]
  );

  // Announcements + notifications
  insert(
    'INSERT INTO announcements (school_id, title, body, audience, author_id, author_name, created_at) VALUES (?,?,?,?,?,?,?)',
    [
      schoolId,
      'Resumption Notice: First Term 2026/2027',
      'All students resume on Monday, 14 September 2026. Boarding students should arrive by 4:00 PM. Fee clearance is required for registration.',
      'all',
      adminId,
      'Mrs. Grace Nwankwo',
      nowIso,
    ]
  );
  insert(
    'INSERT INTO announcements (school_id, title, body, audience, author_id, author_name, created_at) VALUES (?,?,?,?,?,?,?)',
    [
      schoolId,
      'PTA General Meeting',
      'The PTA general meeting holds on Saturday, 3 October 2026 at 10:00 AM in the school hall. All parents and guardians are invited.',
      'parents',
      adminId,
      'Mrs. Grace Nwankwo',
      nowIso,
    ]
  );
  insert(
    'INSERT INTO announcements (school_id, title, body, audience, author_id, author_name, created_at) VALUES (?,?,?,?,?,?,?)',
    [
      schoolId,
      'First Term Examination Timetable Released',
      'The First Term examination timetable is now available. Examinations begin on 24 November 2026. Students should collect the timetable from their form teachers.',
      'students',
      adminId,
      'Mrs. Grace Nwankwo',
      nowIso,
    ]
  );
  insert(
    'INSERT INTO announcements (school_id, title, body, audience, author_id, author_name, created_at) VALUES (?,?,?,?,?,?,?)',
    [
      schoolId,
      'Staff Briefing and Results Submission',
      'All teaching staff should submit examination scores through SchoolSphere before Friday, 5 December 2026. A staff briefing holds on Monday at 8:00 AM.',
      'teachers',
      adminId,
      'Mrs. Grace Nwankwo',
      nowIso,
    ]
  );

  notify(schoolId, adminId, 'Welcome to SchoolSphere', 'Your HACSS workspace is ready. Review pending applications, student records, fees and results from the admin dashboard.', 'welcome');
  notify(schoolId, teacher1, 'Welcome, Mr. James Okafor', 'Mark attendance and enter examination scores for your classes from your teacher dashboard.', 'welcome');
  notify(schoolId, teacher2, 'Welcome, Mrs. Aisha Bello', 'Mark attendance and enter examination scores for your classes from your teacher dashboard.', 'welcome');
  notify(schoolId, studentUsers['student@hacss.edu'], 'First Term Examination results are available', 'Your First Term Examination results for 2026/2027 have been published. Open Results to view your grades.', 'results');
  notify(schoolId, studentUsers['ada.okeke@hacss.edu'], 'Welcome to SchoolSphere', 'Your student portal is active. Check your results, attendance and fee statement anytime.', 'welcome');
  notify(schoolId, parentId, 'First Term fee statement', 'First Term tuition of ₦95,000 for Chidi Okeke is partially paid (₦50,000 received). Outstanding balance is ₦50,000 plus the PTA Development Levy.', 'fees');
}
