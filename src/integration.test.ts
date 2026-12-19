import { describe, test, expect, beforeAll, afterAll } from 'vitest';
import { getPlatformProxy } from 'wrangler';
import * as fs from 'fs';
import { createDb } from './db/client';
import {
  academicYears,
  semesters,
  classrooms,
  students,
  enrollments,
  assessmentCategories,
  assessments,
  scores,
  users,
  sessions,
  learningObjectives,
  schedules,
  teachingLogs,
  attendanceRecords,
  quizTemplates,
} from './db/schema';
import { and, eq, asc } from 'drizzle-orm';
import { deriveRemedialFlags, computeFinalScoreAfterRemedial } from './lib/remedial';
import { GET as getMatrix } from './pages/api/classrooms/[id]/matrix';
import { GET as getClassrooms, POST as createClassroom } from './pages/api/classrooms/index';
import { PATCH as patchClassroom } from './pages/api/classrooms/[id]';
import { POST as createAcademicYear } from './pages/api/academic-years/index';
import { POST as createSemester } from './pages/api/semesters/index';
import { POST as createCategory } from './pages/api/assessment-categories/index';
import { GET as getAssessments, POST as createAssessment } from './pages/api/assessments/index';
import { PATCH as patchAssessment } from './pages/api/assessments/[id]';
import { GET as getEnrollments } from './pages/api/enrollments/index';
import { POST as importEnrollments } from './pages/api/enrollments/import';
import { PATCH as patchStudent } from './pages/api/students/[id]';
import { GET as getScores } from './pages/api/scores/index';
import { POST as changePassword } from './pages/api/auth/change-password';
import { GET as getAdminUsers, POST as createAdminUser } from './pages/api/admin/users/index';
import { PATCH as patchAdminUser } from './pages/api/admin/users/[id]';
import { GET as getTps, POST as createTp } from './pages/api/tps/index';
import { PATCH as patchTp, DELETE as deleteTp } from './pages/api/tps/[id]';
import { GET as getSchedules, POST as createSchedule } from './pages/api/schedules/index';
import { DELETE as deleteSchedule } from './pages/api/schedules/[id]';
import {
  GET as getAttendance,
  PUT as putAttendance,
} from './pages/api/classrooms/[id]/attendance';
import {
  GET as getTeachingLogs,
  POST as createTeachingLog,
} from './pages/api/teaching-logs/index';
import {
  PATCH as patchTeachingLog,
  DELETE as deleteTeachingLog,
} from './pages/api/teaching-logs/[id]';
import {
  GET as getQuizTemplates,
  POST as createQuizTemplate,
} from './pages/api/quizzes/templates/index';
import {
  PATCH as patchQuizTemplate,
  DELETE as deleteQuizTemplate,
} from './pages/api/quizzes/templates/[id]';
import { POST as cloneQuizTemplate } from './pages/api/quizzes/templates/[id]/clone';
import {
  GET as getQuizAssignments,
  POST as createQuizAssignment,
} from './pages/api/quizzes/assignments/index';
import { PATCH as patchQuizAssignment } from './pages/api/quizzes/assignments/[id]';
import { GET as getQuizAssignmentResults } from './pages/api/quizzes/assignments/[id]/results';
import { POST as gradeQuizAttempt } from './pages/api/quizzes/attempts/[id]/grade';
import { POST as publicQuizEnter } from './pages/api/public/quiz/[code]/enter';
import { POST as publicQuizSubmit } from './pages/api/public/quiz/[code]/submit';
import { POST as publicStudentLookup } from './pages/api/public/student-lookup';
import { quizAttempts, quizAssignments } from './db/schema';

describe('Integration Tests (Local D1 via Wrangler PlatformProxy)', () => {
  let proxy: any;
  let db: ReturnType<typeof createDb>;
  let d1: D1Database;

  beforeAll(async () => {
    proxy = await getPlatformProxy();
    d1 = proxy.env.TMS_DB;
    db = createDb(d1);

    // Apply all migrations
    const migrationFiles = fs.readdirSync('src/db/migrations').filter((f) => f.endsWith('.sql')).sort();
    for (const file of migrationFiles) {
      const migrationSql = fs.readFileSync(`src/db/migrations/${file}`, 'utf8');
      const statements = migrationSql
        .split('--> statement-breakpoint')
        .map((s) => s.trim().replace(/\r?\n/g, ' '))
        .filter(Boolean);

      for (const statement of statements) {
        try {
          await d1.prepare(statement).run();
        } catch {
          // Table, column, or index may already exist
        }
      }
    }
  });

  afterAll(async () => {
    if (proxy) {
      await proxy.dispose();
    }
  });

  // Task 16.5 & T1: Migration applies cleanly from scratch and creates all 17 tables & v3 columns/indexes
  test('16.5 Migration applies cleanly and creates all 17 v3 tables and columns', async () => {
    const res = await d1.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all();
    const tableNames = (res.results as { name: string }[]).map((r) => r.name);
    const expectedTables = [
      'academic_years',
      'semesters',
      'classrooms',
      'students',
      'enrollments',
      'assessment_categories',
      'assessments',
      'scores',
      'users',
      'sessions',
      'learning_objectives',
      'schedules',
      'teaching_logs',
      'attendance_records',
      'quiz_templates',
      'quiz_assignments',
      'quiz_attempts',
    ];
    for (const table of expectedTables) {
      expect(tableNames).toContain(table);
    }

    const userCols = await d1.prepare('PRAGMA table_info(users)').all();
    const userColNames = (userCols.results as { name: string }[]).map((c) => c.name);
    expect(userColNames).toContain('display_name');
    expect(userColNames).toContain('role');
    expect(userColNames).toContain('is_active');
    expect(userColNames).toContain('must_change_password');

    const clsCols = await d1.prepare('PRAGMA table_info(classrooms)').all();
    const clsColNames = (clsCols.results as { name: string }[]).map((c) => c.name);
    expect(clsColNames).toContain('teacher_id');
    expect(clsColNames).toContain('grade_level');

    const stuCols = await d1.prepare('PRAGMA table_info(students)').all();
    const stuColNames = (stuCols.results as { name: string }[]).map((c) => c.name);
    expect(stuColNames).toContain('birth_date');

    const asmCols = await d1.prepare('PRAGMA table_info(assessments)').all();
    const asmColNames = (asmCols.results as { name: string }[]).map((c) => c.name);
    expect(asmColNames).toContain('tp_id');
    expect(asmColNames).toContain('kind');

    const idxRes = await d1
      .prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'assessments_classroom_tp_daily_exam_uq'")
      .all();
    expect(idxRes.results).toHaveLength(1);
  });

  // Task 16.1: Academic Year and Semester CRUD and Activation Exclusivity
  test('16.1 Academic Year and Semester CRUD and Activation Exclusivity', async () => {
    const uniqueSuffix = Date.now().toString().slice(-4);
    const [y1] = await db.insert(academicYears).values({ name: `2025/2026-${uniqueSuffix}`, is_active: false }).returning();
    const [y2] = await db.insert(academicYears).values({ name: `2026/2027-${uniqueSuffix}`, is_active: false }).returning();

    expect(y1.is_active).toBe(false);
    expect(y2.is_active).toBe(false);

    await db.update(academicYears).set({ is_active: false });
    await db.update(academicYears).set({ is_active: true }).where(eq(academicYears.id, y1.id));

    let activeYears = await db.select().from(academicYears).where(eq(academicYears.is_active, true));
    expect(activeYears).toHaveLength(1);
    expect(activeYears[0].id).toBe(y1.id);

    await db.update(academicYears).set({ is_active: false });
    await db.update(academicYears).set({ is_active: true }).where(eq(academicYears.id, y2.id));

    activeYears = await db.select().from(academicYears).where(eq(academicYears.is_active, true));
    expect(activeYears).toHaveLength(1);
    expect(activeYears[0].id).toBe(y2.id);

    const [s1] = await db.insert(semesters).values({
      academic_year_id: y2.id,
      name: 'Ganjil',
      term_number: 1,
      is_active: false,
    }).returning();

    await db.insert(semesters).values({
      academic_year_id: y2.id,
      name: 'Genap',
      term_number: 2,
      is_active: false,
    }).returning();

    await db.update(semesters).set({ is_active: false });
    await db.update(semesters).set({ is_active: true }).where(eq(semesters.id, s1.id));

    const activeSemesters = await db.select().from(semesters).where(eq(semesters.is_active, true));
    expect(activeSemesters).toHaveLength(1);
    expect(activeSemesters[0].id).toBe(s1.id);
  });

  // Task 16.2: Classroom, Enrollment, and Student lifecycle
  test('16.2 Classroom, Enrollment, and Student lifecycle', async () => {
    const [activeSem] = await db.select().from(semesters).where(eq(semesters.is_active, true)).limit(1);

    const randName = `8.${Math.floor(Math.random() * 90) + 10}-${Date.now().toString().slice(-3)}`;
    const [cls] = await db.insert(classrooms).values({
      name: randName,
      subject: 'Informatika',
      semester_id: activeSem.id,
    }).returning();

    expect(cls.name).toBe(randName);
    expect(cls.subject).toBe('Informatika');

    const randNis1 = `N${Math.floor(Math.random() * 90000) + 10000}-${Date.now().toString().slice(-3)}`;
    const randNis2 = `N${Math.floor(Math.random() * 90000) + 10000}-${Date.now().toString().slice(-3)}`;

    const [stu1] = await db.insert(students).values({ nis: randNis1, name: 'Budi' }).returning();
    const [stu2] = await db.insert(students).values({ nis: randNis2, name: 'Ani' }).returning();

    await db.insert(enrollments).values({
      classroom_id: cls.id,
      student_id: stu2.id,
      attendance_number: 2,
    });
    await db.insert(enrollments).values({
      classroom_id: cls.id,
      student_id: stu1.id,
      attendance_number: 1,
    });

    const roster = await db
      .select({
        nis: students.nis,
        attendance_number: enrollments.attendance_number,
      })
      .from(enrollments)
      .innerJoin(students, eq(enrollments.student_id, students.id))
      .where(eq(enrollments.classroom_id, cls.id))
      .orderBy(asc(enrollments.attendance_number));

    expect(roster).toHaveLength(2);
    expect(roster[0].attendance_number).toBe(1);
    expect(roster[0].nis).toBe(randNis1);
    expect(roster[1].attendance_number).toBe(2);
    expect(roster[1].nis).toBe(randNis2);
  });

  // Task 16.3: Assessment lifecycle and reorder
  test('16.3 Assessment lifecycle and reorder', async () => {
    const [cls] = await db.select().from(classrooms).limit(1);

    const randCatName = `Cat-${Math.floor(Math.random() * 9000) + 1000}-${Date.now().toString().slice(-3)}`;
    const [cat] = await db.insert(assessmentCategories).values({
      name: randCatName,
      weight: 20.0,
    }).returning();

    const [a1] = await db.insert(assessments).values({
      classroom_id: cls.id,
      category_id: cat.id,
      title: `Tugas A-${Date.now()}`,
      max_score: 100,
      passing_score: 75,
      order_index: 1,
    }).returning();

    const [a2] = await db.insert(assessments).values({
      classroom_id: cls.id,
      category_id: cat.id,
      title: `Tugas B-${Date.now()}`,
      max_score: 100,
      passing_score: 75,
      order_index: 2,
    }).returning();

    await db.update(assessments).set({ order_index: 2 }).where(eq(assessments.id, a1.id));
    await db.update(assessments).set({ order_index: 1 }).where(eq(assessments.id, a2.id));

    const reordered = await db
      .select()
      .from(assessments)
      .where(eq(assessments.classroom_id, cls.id))
      .orderBy(asc(assessments.order_index));

    const reorderedIds = reordered.map((r) => r.id);
    expect(reorderedIds.indexOf(a2.id)).toBeLessThan(reorderedIds.indexOf(a1.id));
  });

  // Task 16.4: Score entry and remedial engine
  test('16.4 Score entry and remedial engine', async () => {
    const [cls] = await db.select().from(classrooms).limit(1);
    const [cat] = await db.select().from(assessmentCategories).limit(1);

    const randSuffix = Date.now().toString() + Math.random().toString(36).substring(2, 6);
    const [stu] = await db.insert(students).values({ nis: `S-${randSuffix}`, name: 'Remedial Student' }).returning();
    const [asm] = await db.insert(assessments).values({
      classroom_id: cls.id,
      category_id: cat.id,
      title: `Exam-${randSuffix}`,
      max_score: 100,
      passing_score: 75,
      order_index: 999,
    }).returning();

    const flags = deriveRemedialFlags(60, asm.passing_score);
    expect(flags.is_remedial).toBe(true);
    expect(flags.final_score).toBe(60);

    const [scoreRow] = await db.insert(scores).values({
      assessment_id: asm.id,
      student_id: stu.id,
      raw_score: 60,
      final_score: flags.final_score,
      is_remedial: flags.is_remedial,
    }).returning();

    expect(scoreRow.is_remedial).toBe(true);
    expect(scoreRow.final_score).toBe(60);

    const finalAfterRemedial = computeFinalScoreAfterRemedial(85, asm.passing_score);
    expect(finalAfterRemedial).toBe(75);

    const [updatedScore] = await db.update(scores).set({
      remedial_score: 85,
      final_score: finalAfterRemedial,
    }).where(eq(scores.id, scoreRow.id)).returning();

    expect(updatedScore.remedial_score).toBe(85);
    expect(updatedScore.final_score).toBe(75);
  });

  // Partial unique index test for DAILY_EXAM per (classroom_id, tp_id)
  test('T1 Partial unique index allows multiple TASKs and NULL-tp DAILY_EXAMs, rejects duplicate DAILY_EXAM per TP', async () => {
    const { createUser } = await import('./lib/auth');
    const [activeSem] = await db.select().from(semesters).where(eq(semesters.is_active, true)).limit(1);
    const [cat] = await db.select().from(assessmentCategories).limit(1);
    const teacher = await createUser(`tp-teacher-${Date.now()}`, 'Pass1234!', db, {
      displayName: 'TP Teacher',
      role: 'TEACHER',
    });

    const [cls] = await db.insert(classrooms).values({
      semester_id: activeSem.id,
      name: `8.TP-${Date.now().toString().slice(-4)}`,
      subject: 'Informatika',
      teacher_id: teacher.id,
      grade_level: 8,
    }).returning();

    const [tp] = await db.insert(learningObjectives).values({
      semester_id: activeSem.id,
      grade_level: 8,
      code: `TP-8.1-${Date.now().toString().slice(-4)}`,
      element: 'BK',
      description: 'Berpikir Komputasional',
      kktp: 75,
      created_by: teacher.id,
    }).returning();

    // Multiple TASK assessments for same (classroom_id, tp_id) allowed
    await db.insert(assessments).values({
      classroom_id: cls.id,
      category_id: cat.id,
      title: 'Tugas TP 1',
      max_score: 100,
      passing_score: 75,
      order_index: 1,
      tp_id: tp.id,
      kind: 'TASK',
    });
    await db.insert(assessments).values({
      classroom_id: cls.id,
      category_id: cat.id,
      title: 'Tugas TP 2',
      max_score: 100,
      passing_score: 75,
      order_index: 2,
      tp_id: tp.id,
      kind: 'TASK',
    });

    // Multiple DAILY_EXAM with tp_id = null allowed
    await db.insert(assessments).values({
      classroom_id: cls.id,
      category_id: cat.id,
      title: 'UH Null 1',
      max_score: 100,
      passing_score: 75,
      order_index: 3,
      tp_id: null,
      kind: 'DAILY_EXAM',
    });
    await db.insert(assessments).values({
      classroom_id: cls.id,
      category_id: cat.id,
      title: 'UH Null 2',
      max_score: 100,
      passing_score: 75,
      order_index: 4,
      tp_id: null,
      kind: 'DAILY_EXAM',
    });

    // First DAILY_EXAM for (classroom_id, tp_id) succeeds
    await db.insert(assessments).values({
      classroom_id: cls.id,
      category_id: cat.id,
      title: 'UH TP 1',
      max_score: 100,
      passing_score: 75,
      order_index: 5,
      tp_id: tp.id,
      kind: 'DAILY_EXAM',
    });

    // Second DAILY_EXAM for same (classroom_id, tp_id) must fail
    await expect(
      db.insert(assessments).values({
        classroom_id: cls.id,
        category_id: cat.id,
        title: 'UH TP 2',
        max_score: 100,
        passing_score: 75,
        order_index: 6,
        tp_id: tp.id,
        kind: 'DAILY_EXAM',
      }),
    ).rejects.toThrow();
  });

  // Task 16.7: User and Session Authentication Round-Trip with RBAC & inactive user rejection
  test('16.7 User and Session Authentication Round-Trip & inactive user rejection', async () => {
    const { createUser, verifyPassword, createSession, validateSession, destroySession } = await import('./lib/auth');

    const testUser = `teacher-${Date.now()}`;
    const testPass = 'Password123!';

    const user = await createUser(testUser, testPass, db, {
      displayName: 'Guru Informatika',
      role: 'TEACHER',
      isActive: true,
      mustChangePassword: true,
    });
    expect(user.id).toBeDefined();
    expect(user.username).toBe(testUser);
    expect(user.role).toBe('TEACHER');
    expect(user.mustChangePassword).toBe(true);

    const [dbUser] = await db.select().from(users).where(eq(users.id, user.id));
    expect(await verifyPassword(testPass, dbUser.password_hash, dbUser.salt)).toBe(true);
    expect(await verifyPassword('WrongPassword', dbUser.password_hash, dbUser.salt)).toBe(false);

    const sessionId = await createSession(user.id, db);
    expect(sessionId).toBeDefined();

    const sessionData = await validateSession(sessionId, db);
    expect(sessionData).not.toBeNull();
    expect(sessionData?.user).toEqual({
      id: user.id,
      username: testUser,
      displayName: 'Guru Informatika',
      role: 'TEACHER',
      isActive: true,
      mustChangePassword: true,
    });

    // Deactivating user causes validateSession to reject the session
    await db.update(users).set({ is_active: false }).where(eq(users.id, user.id));
    const inactiveSession = await validateSession(sessionId, db);
    expect(inactiveSession).toBeNull();

    // Reactivate & clean up session
    await db.update(users).set({ is_active: true }).where(eq(users.id, user.id));
    await destroySession(sessionId, db);
    const expiredOrDeleted = await validateSession(sessionId, db);
    expect(expiredOrDeleted).toBeNull();
  });

  // T1 RBAC: Matrix API, Classroom Scoping, Admin Guards & Password Change
  test('T1 RBAC: Matrix rejects unauthenticated/non-owner, allows owner and ADMIN', async () => {
    const { createUser } = await import('./lib/auth');
    const [activeSem] = await db.select().from(semesters).where(eq(semesters.is_active, true)).limit(1);

    const owner = await createUser(`owner-${Date.now()}`, 'Pass1234!', db, { role: 'TEACHER', displayName: 'Owner' });
    const other = await createUser(`other-${Date.now()}`, 'Pass1234!', db, { role: 'TEACHER', displayName: 'Other' });
    const admin = await createUser(`admin-${Date.now()}`, 'Pass1234!', db, { role: 'ADMIN', displayName: 'Admin' });

    const [cls] = await db.insert(classrooms).values({
      semester_id: activeSem.id,
      name: `8.RBAC-${Date.now().toString().slice(-4)}`,
      subject: 'Informatika',
      teacher_id: owner.id,
      grade_level: 8,
    }).returning();

    // Unauthenticated -> 401
    const unauthRes = await getMatrix({
      params: { id: String(cls.id) },
      locals: { runtime: { env: { TMS_DB: d1 } } },
    } as any);
    expect(unauthRes.status).toBe(401);

    // Non-owner teacher -> 403
    const otherRes = await getMatrix({
      params: { id: String(cls.id) },
      locals: { runtime: { env: { TMS_DB: d1 } }, user: other },
    } as any);
    expect(otherRes.status).toBe(403);

    // Owner teacher -> 200
    const ownerRes = await getMatrix({
      params: { id: String(cls.id) },
      locals: { runtime: { env: { TMS_DB: d1 } }, user: owner },
    } as any);
    expect(ownerRes.status).toBe(200);
    expect(ownerRes.headers.get('Cache-Control')).toBe('private, no-store');

    // Admin -> 200
    const adminRes = await getMatrix({
      params: { id: String(cls.id) },
      locals: { runtime: { env: { TMS_DB: d1 } }, user: admin },
    } as any);
    expect(adminRes.status).toBe(200);
  });

  test('T1 RBAC: Admin guards block TEACHER on academic-years, semesters, categories', async () => {
    const { createUser } = await import('./lib/auth');
    const teacher = await createUser(`t-admin-chk-${Date.now()}`, 'Pass1234!', db, { role: 'TEACHER' });
    const admin = await createUser(`a-admin-chk-${Date.now()}`, 'Pass1234!', db, { role: 'ADMIN' });

    const req = (body: unknown) =>
      new Request('http://localhost/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });

    const ayTeacher = await createAcademicYear({
      locals: { runtime: { env: { TMS_DB: d1 } }, user: teacher },
      request: req({ name: `2099/2100-${Date.now().toString().slice(-3)}` }),
    } as any);
    expect(ayTeacher.status).toBe(403);

    const semTeacher = await createSemester({
      locals: { runtime: { env: { TMS_DB: d1 } }, user: teacher },
      request: req({ academic_year_id: 1, name: 'Ganjil', term_number: 1 }),
    } as any);
    expect(semTeacher.status).toBe(403);

    const catTeacher = await createCategory({
      locals: { runtime: { env: { TMS_DB: d1 } }, user: teacher },
      request: req({ name: `Cat-${Date.now()}`, weight: 10 }),
    } as any);
    expect(catTeacher.status).toBe(403);

    const ayAdmin = await createAcademicYear({
      locals: { runtime: { env: { TMS_DB: d1 } }, user: admin },
      request: req({ name: `2098/2099-${Date.now().toString().slice(-4)}` }),
    } as any);
    expect(ayAdmin.status).toBe(201);
  });

  test('T1 RBAC: Classrooms listing & assessments/enrollments/scores enforce ownership', async () => {
    const { createUser } = await import('./lib/auth');
    const [activeSem] = await db.select().from(semesters).where(eq(semesters.is_active, true)).limit(1);
    const [cat] = await db.select().from(assessmentCategories).limit(1);

    const t1 = await createUser(`t1-${Date.now()}`, 'Pass1234!', db, { role: 'TEACHER' });
    const t2 = await createUser(`t2-${Date.now()}`, 'Pass1234!', db, { role: 'TEACHER' });
    const admin = await createUser(`adm-${Date.now()}`, 'Pass1234!', db, { role: 'ADMIN' });

    const [cls1] = await db.insert(classrooms).values({
      semester_id: activeSem.id,
      name: `8.T1-${Date.now().toString().slice(-4)}`,
      subject: 'Informatika',
      teacher_id: t1.id,
    }).returning();

    const [cls2] = await db.insert(classrooms).values({
      semester_id: activeSem.id,
      name: `8.T2-${Date.now().toString().slice(-4)}`,
      subject: 'Informatika',
      teacher_id: t2.id,
    }).returning();

    // Classroom list scoping
    const t1ListRes = await getClassrooms({
      locals: { runtime: { env: { TMS_DB: d1 } }, user: t1 },
      url: new URL('http://localhost/api/classrooms'),
    } as any);
    expect(t1ListRes.status).toBe(200);
    const t1Rows = (await t1ListRes.json()) as { id: number }[];
    expect(t1Rows.some((r) => r.id === cls1.id)).toBe(true);
    expect(t1Rows.some((r) => r.id === cls2.id)).toBe(false);

    const adminListRes = await getClassrooms({
      locals: { runtime: { env: { TMS_DB: d1 } }, user: admin },
      url: new URL('http://localhost/api/classrooms'),
    } as any);
    expect(adminListRes.status).toBe(200);
    const adminRows = (await adminListRes.json()) as { id: number }[];
    expect(adminRows.some((r) => r.id === cls1.id)).toBe(true);
    expect(adminRows.some((r) => r.id === cls2.id)).toBe(true);

    // Non-owner blocked on assessments, enrollments, scores
    const asmGetDenied = await getAssessments({
      locals: { runtime: { env: { TMS_DB: d1 } }, user: t2 },
      url: new URL(`http://localhost/api/assessments?classroom_id=${cls1.id}`),
    } as any);
    expect(asmGetDenied.status).toBe(403);

    const asmPostDenied = await createAssessment({
      locals: { runtime: { env: { TMS_DB: d1 } }, user: t2 },
      request: new Request('http://localhost/api/assessments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          classroom_id: cls1.id,
          category_id: cat.id,
          title: 'Blocked Assessment',
          max_score: 100,
          passing_score: 75,
        }),
      }),
    } as any);
    expect(asmPostDenied.status).toBe(403);

    const enrGetDenied = await getEnrollments({
      locals: { runtime: { env: { TMS_DB: d1 } }, user: t2 },
      url: new URL(`http://localhost/api/enrollments?classroom_id=${cls1.id}`),
    } as any);
    expect(enrGetDenied.status).toBe(403);

    const scoreGetDenied = await getScores({
      locals: { runtime: { env: { TMS_DB: d1 } }, user: t2 },
      url: new URL(`http://localhost/api/scores?classroom_id=${cls1.id}`),
    } as any);
    expect(scoreGetDenied.status).toBe(403);
  });

  test('T1 Self-service password change validates current password, min length, and clears must_change_password', async () => {
    const { createUser, verifyPassword } = await import('./lib/auth');
    const user = await createUser(`pw-${Date.now()}`, '12345678', db, {
      displayName: 'PW Teacher',
      role: 'TEACHER',
      mustChangePassword: true,
    });

    const mkReq = (body: unknown) =>
      new Request('http://localhost/api/auth/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });

    // Unauthenticated -> 401
    const unauth = await changePassword({
      locals: { runtime: { env: { TMS_DB: d1 } } },
      request: mkReq({ currentPassword: '12345678', newPassword: 'NewPassword123' }),
    } as any);
    expect(unauth.status).toBe(401);

    // Too short -> 400
    const shortRes = await changePassword({
      locals: { runtime: { env: { TMS_DB: d1 } }, user },
      request: mkReq({ currentPassword: '12345678', newPassword: 'short' }),
    } as any);
    expect(shortRes.status).toBe(400);

    // Wrong current password -> 400
    const wrongRes = await changePassword({
      locals: { runtime: { env: { TMS_DB: d1 } }, user },
      request: mkReq({ currentPassword: 'wrongpass', newPassword: 'NewPassword123' }),
    } as any);
    expect(wrongRes.status).toBe(400);

    // Valid password change -> 200 & clears must_change_password
    const okRes = await changePassword({
      locals: { runtime: { env: { TMS_DB: d1 } }, user },
      request: mkReq({ currentPassword: '12345678', newPassword: 'NewPassword123' }),
    } as any);
    expect(okRes.status).toBe(200);

    const [updated] = await db.select().from(users).where(eq(users.id, user.id)).limit(1);
    expect(updated.must_change_password).toBe(false);
    expect(await verifyPassword('NewPassword123', updated.password_hash, updated.salt)).toBe(true);
    expect(await verifyPassword('12345678', updated.password_hash, updated.salt)).toBe(false);
  });

  // Ticket T2: Admin Users CRUD, self-protection, and session revocation on password reset
  test('T2 Admin Users CRUD, self-demotion/deactivation block, and session revocation', async () => {
    const { createUser, createSession, validateSession, verifyPassword } = await import('./lib/auth');
    const suffix = Date.now().toString();
    const admin = await createUser(`t2-admin-${suffix}`, 'AdminPass123!', db, {
      displayName: 'T2 Admin',
      role: 'ADMIN',
    });
    const teacher = await createUser(`t2-teacher-${suffix}`, 'TeachPass123!', db, {
      displayName: 'T2 Teacher',
      role: 'TEACHER',
    });

    const mkReq = (method: string, body?: unknown) =>
      new Request('http://localhost/api/admin/users', {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });

    // Non-admin blocked
    expect((await getAdminUsers({ locals: { runtime: { env: { TMS_DB: d1 } }, user: teacher } } as any)).status).toBe(403);
    expect(
      (
        await createAdminUser({
          locals: { runtime: { env: { TMS_DB: d1 } }, user: teacher },
          request: mkReq('POST', { username: `blocked-${suffix}`, displayName: 'B', password: 'Password123' }),
        } as any)
      ).status,
    ).toBe(403);
    expect(
      (
        await patchAdminUser({
          params: { id: teacher.id },
          locals: { runtime: { env: { TMS_DB: d1 } }, user: teacher },
          request: mkReq('PATCH', { displayName: 'Nope' }),
        } as any)
      ).status,
    ).toBe(403);

    // Admin creates teacher (mustChangePassword defaults to true, no hash/salt leaked)
    const weakRes = await createAdminUser({
      locals: { runtime: { env: { TMS_DB: d1 } }, user: admin },
      request: mkReq('POST', { username: `weak-${suffix}`, displayName: 'Weak', password: 'short' }),
    } as any);
    expect(weakRes.status).toBe(400);

    const newUsername = `created-guru-${suffix}`;
    const createRes = await createAdminUser({
      locals: { runtime: { env: { TMS_DB: d1 } }, user: admin },
      request: mkReq('POST', {
        username: newUsername,
        displayName: 'Guru Baru',
        role: 'TEACHER',
        password: 'InitialPassword123',
      }),
    } as any);
    expect(createRes.status).toBe(201);
    const createdUser = (await createRes.json()) as Record<string, any>;
    expect(createdUser.username).toBe(newUsername);
    expect(createdUser.mustChangePassword).toBe(true);
    expect(createdUser.password_hash).toBeUndefined();
    expect(createdUser.passwordHash).toBeUndefined();
    expect(createdUser.salt).toBeUndefined();

    // Duplicate username -> 409
    const dupRes = await createAdminUser({
      locals: { runtime: { env: { TMS_DB: d1 } }, user: admin },
      request: mkReq('POST', {
        username: newUsername,
        displayName: 'Duplicate',
        password: 'InitialPassword123',
      }),
    } as any);
    expect(dupRes.status).toBe(409);

    // GET lists safe fields + classroomCount
    const listRes = await getAdminUsers({ locals: { runtime: { env: { TMS_DB: d1 } }, user: admin } } as any);
    expect(listRes.status).toBe(200);
    const list = (await listRes.json()) as Record<string, any>[];
    const found = list.find((u) => u.id === createdUser.id);
    expect(found).toBeDefined();
    expect(found!.classroomCount).toBe(0);
    expect(found!.password_hash).toBeUndefined();
    expect(found!.salt).toBeUndefined();

    // Self-deactivation and self-demotion blocked with 400 CANNOT_MODIFY_SELF
    const selfDeactivate = await patchAdminUser({
      params: { id: admin.id },
      locals: { runtime: { env: { TMS_DB: d1 } }, user: admin },
      request: mkReq('PATCH', { isActive: false }),
    } as any);
    expect(selfDeactivate.status).toBe(400);
    expect(((await selfDeactivate.json()) as any).error).toBe('CANNOT_MODIFY_SELF');

    const selfDemote = await patchAdminUser({
      params: { id: admin.id },
      locals: { runtime: { env: { TMS_DB: d1 } }, user: admin },
      request: mkReq('PATCH', { role: 'TEACHER' }),
    } as any);
    expect(selfDemote.status).toBe(400);
    expect(((await selfDemote.json()) as any).error).toBe('CANNOT_MODIFY_SELF');

    // Password reset rehashes, sets must_change_password = true, and revokes all active sessions
    const sess1 = await createSession(createdUser.id, db);
    const sess2 = await createSession(createdUser.id, db);
    expect(await validateSession(sess1, db)).not.toBeNull();

    const resetRes = await patchAdminUser({
      params: { id: createdUser.id },
      locals: { runtime: { env: { TMS_DB: d1 } }, user: admin },
      request: mkReq('PATCH', { newPassword: 'ResetPassword999' }),
    } as any);
    expect(resetRes.status).toBe(200);
    const resetBody = (await resetRes.json()) as any;
    expect(resetBody.mustChangePassword).toBe(true);
    expect(resetBody.salt).toBeUndefined();

    const remainingSessions = await db
      .select()
      .from(sessions)
      .where(eq(sessions.user_id, createdUser.id));
    expect(remainingSessions).toHaveLength(0);
    expect(await validateSession(sess1, db)).toBeNull();
    expect(await validateSession(sess2, db)).toBeNull();

    const [dbResetUser] = await db.select().from(users).where(eq(users.id, createdUser.id)).limit(1);
    expect(await verifyPassword('ResetPassword999', dbResetUser.password_hash, dbResetUser.salt)).toBe(true);
  });

  // Ticket T2: Classroom assignment & archived semester guard
  test('T2 Classroom POST/PATCH enforces Admin-only, gradeLevel 7-9, teacher validation, and SEMESTER_ARCHIVED', async () => {
    const { createUser } = await import('./lib/auth');
    const suffix = Date.now().toString().slice(-5);
    const [activeSem] = await db.select().from(semesters).where(eq(semesters.is_active, true)).limit(1);
    const [archivedSem] = await db.select().from(semesters).where(eq(semesters.is_active, false)).limit(1);

    const admin = await createUser(`cls-adm-${suffix}`, 'AdminPass123!', db, { role: 'ADMIN' });
    const t1 = await createUser(`cls-t1-${suffix}`, 'TeachPass123!', db, { role: 'TEACHER', displayName: 'Guru A' });
    const t2 = await createUser(`cls-t2-${suffix}`, 'TeachPass123!', db, { role: 'TEACHER', displayName: 'Guru B' });

    const req = (method: string, body: unknown) =>
      new Request('http://localhost/api/classrooms', {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });

    // Teacher cannot create classroom
    const deniedCreate = await createClassroom({
      locals: { runtime: { env: { TMS_DB: d1 } }, user: t1 },
      request: req('POST', { semesterId: activeSem.id, name: `7A-${suffix}`, gradeLevel: 7 }),
    } as any);
    expect(deniedCreate.status).toBe(403);

    // Invalid teacherId -> 422
    const badTeacher = await createClassroom({
      locals: { runtime: { env: { TMS_DB: d1 } }, user: admin },
      request: req('POST', { semesterId: activeSem.id, name: `7Bad-${suffix}`, gradeLevel: 7, teacherId: 'nonexistent-id' }),
    } as any);
    expect(badTeacher.status).toBe(422);

    // Admin creates classroom with default subject 'Informatika'
    const okCreate = await createClassroom({
      locals: { runtime: { env: { TMS_DB: d1 } }, user: admin },
      request: req('POST', { semesterId: activeSem.id, name: `7A-${suffix}`, gradeLevel: 7, teacherId: t1.id }),
    } as any);
    expect(okCreate.status).toBe(201);
    const cls = (await okCreate.json()) as any;
    expect(cls.subject).toBe('Informatika');
    expect(cls.grade_level).toBe(7);
    expect(cls.teacher_id).toBe(t1.id);

    // Teacher cannot PATCH classroom
    const deniedPatch = await patchClassroom({
      params: { id: String(cls.id) },
      locals: { runtime: { env: { TMS_DB: d1 } }, user: t1 },
      request: req('PATCH', { teacherId: t2.id }),
    } as any);
    expect(deniedPatch.status).toBe(403);

    // Admin reassigns teacher and updates gradeLevel
    const okPatch = await patchClassroom({
      params: { id: String(cls.id) },
      locals: { runtime: { env: { TMS_DB: d1 } }, user: admin },
      request: req('PATCH', { name: `9A-${suffix}`, gradeLevel: 9, teacherId: t2.id }),
    } as any);
    expect(okPatch.status).toBe(200);
    const patched = (await okPatch.json()) as any;
    expect(patched.name).toBe(`9A-${suffix}`);
    expect(patched.grade_level).toBe(9);
    expect(patched.teacher_id).toBe(t2.id);

    // Archived semester guard on PATCH
    const [archivedCls] = await db.insert(classrooms).values({
      semester_id: archivedSem.id,
      name: `8Arch-${suffix}`,
      subject: 'Informatika',
      grade_level: 8,
      teacher_id: t1.id,
    }).returning();

    const archPatch = await patchClassroom({
      params: { id: String(archivedCls.id) },
      locals: { runtime: { env: { TMS_DB: d1 } }, user: admin },
      request: req('PATCH', { teacherId: t2.id }),
    } as any);
    expect(archPatch.status).toBe(403);
    expect(((await archPatch.json()) as any).code).toBe('SEMESTER_ARCHIVED');
  });

  // Ticket T2: 4-col TSV import (non-destructive 3-col re-import) & PATCH /api/students/[id]
  test('T2 4-column TSV import stores canonical DDMMYYYY, 3-column preserves DOB, and PATCH student enforces RBAC', async () => {
    const { createUser } = await import('./lib/auth');
    const suffix = Date.now().toString().slice(-5);
    const [activeSem] = await db.select().from(semesters).where(eq(semesters.is_active, true)).limit(1);

    const owner = await createUser(`dob-own-${suffix}`, 'Pass1234!', db, { role: 'TEACHER' });
    const other = await createUser(`dob-oth-${suffix}`, 'Pass1234!', db, { role: 'TEACHER' });
    const [cls] = await db.insert(classrooms).values({
      semester_id: activeSem.id,
      name: `8DOB-${suffix}`,
      subject: 'Informatika',
      grade_level: 8,
      teacher_id: owner.id,
    }).returning();

    const nis1 = `D1${suffix}`;
    const nis2 = `D2${suffix}`;
    const nis3 = `D3${suffix}`;

    const tsv4 = [
      'No\tNo Induk\tNama Siswa\tTanggal Lahir',
      `1\t${nis1}\tSiswa Satu\t15/08/2012`,
      `2\t${nis2}\tSiswa Dua\t2012-03-21`,
      `3\t${nis3}\tSiswa Tiga\t05112011`,
    ].join('\n');

    const imp4Res = await importEnrollments({
      locals: { runtime: { env: { TMS_DB: d1 } }, user: owner },
      request: new Request('http://localhost/api/enrollments/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ classroom_id: cls.id, tsv: tsv4 }),
      }),
    } as any);
    expect(imp4Res.status).toBe(200);
    const imp4Data = (await imp4Res.json()) as any;
    expect(imp4Data.created).toBe(3);

    const [s1] = await db.select().from(students).where(eq(students.nis, nis1)).limit(1);
    const [s2] = await db.select().from(students).where(eq(students.nis, nis2)).limit(1);
    const [s3] = await db.select().from(students).where(eq(students.nis, nis3)).limit(1);
    expect(s1.birth_date).toBe('15082012');
    expect(s2.birth_date).toBe('21032012');
    expect(s3.birth_date).toBe('05112011');

    // Re-import legacy 3-column TSV with updated name -> must NOT wipe birth_date
    const tsv3 = [
      'No\tNo Induk\tNama Siswa',
      `1\t${nis1}\tSiswa Satu Updated`,
    ].join('\n');

    const imp3Res = await importEnrollments({
      locals: { runtime: { env: { TMS_DB: d1 } }, user: owner },
      request: new Request('http://localhost/api/enrollments/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ classroom_id: cls.id, tsv: tsv3 }),
      }),
    } as any);
    expect(imp3Res.status).toBe(200);

    const [s1After] = await db.select().from(students).where(eq(students.id, s1.id)).limit(1);
    expect(s1After.name).toBe('Siswa Satu Updated');
    expect(s1After.birth_date).toBe('15082012');

    // PATCH /api/students/[id]: non-owner blocked -> 403
    const deniedStu = await patchStudent({
      params: { id: String(s1.id) },
      locals: { runtime: { env: { TMS_DB: d1 } }, user: other },
      request: new Request(`http://localhost/api/students/${s1.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ birthDate: '01/01/2012' }),
      }),
    } as any);
    expect(deniedStu.status).toBe(403);

    // Invalid calendar date rejected -> 422
    const badDobStu = await patchStudent({
      params: { id: String(s1.id) },
      locals: { runtime: { env: { TMS_DB: d1 } }, user: owner },
      request: new Request(`http://localhost/api/students/${s1.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ birthDate: '29022011' }),
      }),
    } as any);
    expect(badDobStu.status).toBe(422);

    // Owner updates name and normalizes DOB -> 200
    const okStu = await patchStudent({
      params: { id: String(s1.id) },
      locals: { runtime: { env: { TMS_DB: d1 } }, user: owner },
      request: new Request(`http://localhost/api/students/${s1.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Siswa Satu Final', birthDate: '2012-09-07' }),
      }),
    } as any);
    expect(okStu.status).toBe(200);
    const stuUpdated = (await okStu.json()) as any;
    expect(stuUpdated.name).toBe('Siswa Satu Final');
    expect(stuUpdated.birth_date).toBe('07092012');
  });

  // Ticket T2: MGMP TP Bank CRUD, duplicate code check, Teacher read-only & 409 TP_IN_USE guard
  test('T2 TP Bank CRUD, filtering, duplicate rejection, teacher read-only, and TP_IN_USE delete guard', async () => {
    const { createUser } = await import('./lib/auth');
    const suffix = Date.now().toString().slice(-5);
    const [activeSem] = await db.select().from(semesters).where(eq(semesters.is_active, true)).limit(1);
    const [archivedSem] = await db.select().from(semesters).where(eq(semesters.is_active, false)).limit(1);
    const [cat] = await db.select().from(assessmentCategories).limit(1);

    const admin = await createUser(`tp-adm-${suffix}`, 'AdminPass123!', db, { role: 'ADMIN' });
    const teacher = await createUser(`tp-tch-${suffix}`, 'TeachPass123!', db, { role: 'TEACHER' });

    const mkReq = (method: string, body?: unknown) =>
      new Request('http://localhost/api/tps', {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });

    // Teacher blocked from mutating TPs
    expect(
      (
        await createTp({
          locals: { runtime: { env: { TMS_DB: d1 } }, user: teacher },
          request: mkReq('POST', {
            semesterId: activeSem.id,
            gradeLevel: 7,
            code: `TP-T-${suffix}`,
            element: 'BK',
            description: 'Blocked',
          }),
        } as any)
      ).status,
    ).toBe(403);

    // Admin creates TP
    const code = `TP-BK-${suffix}`;
    const createRes = await createTp({
      locals: { runtime: { env: { TMS_DB: d1 } }, user: admin },
      request: mkReq('POST', {
        semesterId: activeSem.id,
        gradeLevel: 7,
        code,
        element: 'BK',
        description: 'Menerapkan berpikir komputasional',
        kktp: 78,
      }),
    } as any);
    expect(createRes.status).toBe(201);
    const tp = (await createRes.json()) as any;
    expect(tp.code).toBe(code);
    expect(tp.kktp).toBe(78);

    // Duplicate (semester_id, grade_level, code) -> 409
    const dupRes = await createTp({
      locals: { runtime: { env: { TMS_DB: d1 } }, user: admin },
      request: mkReq('POST', {
        semesterId: activeSem.id,
        gradeLevel: 7,
        code,
        element: 'BK',
        description: 'Duplicate',
      }),
    } as any);
    expect(dupRes.status).toBe(409);

    // Teacher can GET and filter
    const listRes = await getTps({
      locals: { runtime: { env: { TMS_DB: d1 } }, user: teacher },
      url: new URL(`http://localhost/api/tps?semesterId=${activeSem.id}&gradeLevel=7&element=BK`),
    } as any);
    expect(listRes.status).toBe(200);
    const filtered = (await listRes.json()) as any[];
    expect(filtered.some((row) => row.id === tp.id)).toBe(true);

    // Teacher cannot PATCH or DELETE
    expect(
      (
        await patchTp({
          params: { id: String(tp.id) },
          locals: { runtime: { env: { TMS_DB: d1 } }, user: teacher },
          request: mkReq('PATCH', { kktp: 80 }),
        } as any)
      ).status,
    ).toBe(403);
    expect(
      (
        await deleteTp({
          params: { id: String(tp.id) },
          locals: { runtime: { env: { TMS_DB: d1 } }, user: teacher },
        } as any)
      ).status,
    ).toBe(403);

    // Admin PATCH updates description and kktp
    const patchRes = await patchTp({
      params: { id: String(tp.id) },
      locals: { runtime: { env: { TMS_DB: d1 } }, user: admin },
      request: mkReq('PATCH', { description: 'Deskripsi diperbarui', kktp: 80 }),
    } as any);
    expect(patchRes.status).toBe(200);
    expect(((await patchRes.json()) as any).kktp).toBe(80);

    // Archived semester TP mutation rejected -> 403 SEMESTER_ARCHIVED
    const [archTp] = await db.insert(learningObjectives).values({
      semester_id: archivedSem.id,
      grade_level: 8,
      code: `TP-ARCH-${suffix}`,
      element: 'AP',
      description: 'Archived TP',
      kktp: 75,
      created_by: admin.id,
    }).returning();
    const archPatch = await patchTp({
      params: { id: String(archTp.id) },
      locals: { runtime: { env: { TMS_DB: d1 } }, user: admin },
      request: mkReq('PATCH', { kktp: 82 }),
    } as any);
    expect(archPatch.status).toBe(403);
    expect(((await archPatch.json()) as any).code).toBe('SEMESTER_ARCHIVED');

    // Referential delete guards: assessments, teaching_logs, quiz_templates -> 409 TP_IN_USE
    const [cls] = await db.insert(classrooms).values({
      semester_id: activeSem.id,
      name: `7TP-${suffix}`,
      subject: 'Informatika',
      grade_level: 7,
      teacher_id: teacher.id,
    }).returning();

    const [asmRef] = await db.insert(assessments).values({
      classroom_id: cls.id,
      category_id: cat.id,
      title: `AsmRef-${suffix}`,
      max_score: 100,
      passing_score: 75,
      order_index: 1,
      tp_id: tp.id,
      kind: 'TASK',
    }).returning();

    const delBlockedAsm = await deleteTp({
      params: { id: String(tp.id) },
      locals: { runtime: { env: { TMS_DB: d1 } }, user: admin },
    } as any);
    expect(delBlockedAsm.status).toBe(409);
    expect(((await delBlockedAsm.json()) as any).code).toBe('TP_IN_USE');
    await db.delete(assessments).where(eq(assessments.id, asmRef.id));

    const [logRef] = await db.insert(teachingLogs).values({
      classroom_id: cls.id,
      teacher_id: teacher.id,
      tp_id: tp.id,
      meeting_date: '2026-12-19',
      topic_covered: 'Test topic',
      created_at: Date.now(),
    }).returning();

    const delBlockedLog = await deleteTp({
      params: { id: String(tp.id) },
      locals: { runtime: { env: { TMS_DB: d1 } }, user: admin },
    } as any);
    expect(delBlockedLog.status).toBe(409);
    expect(((await delBlockedLog.json()) as any).code).toBe('TP_IN_USE');
    await db.delete(teachingLogs).where(eq(teachingLogs.id, logRef.id));

    const [quizRef] = await db.insert(quizTemplates).values({
      created_by: admin.id,
      grade_level: 7,
      tp_id: tp.id,
      title: `QuizRef-${suffix}`,
      questions_json: '[]',
      created_at: Date.now(),
    }).returning();

    const delBlockedQuiz = await deleteTp({
      params: { id: String(tp.id) },
      locals: { runtime: { env: { TMS_DB: d1 } }, user: admin },
    } as any);
    expect(delBlockedQuiz.status).toBe(409);
    expect(((await delBlockedQuiz.json()) as any).code).toBe('TP_IN_USE');
    await db.delete(quizTemplates).where(eq(quizTemplates.id, quizRef.id));

    // Once unreferenced, DELETE succeeds
    const delOk = await deleteTp({
      params: { id: String(tp.id) },
      locals: { runtime: { env: { TMS_DB: d1 } }, user: admin },
    } as any);
    expect(delOk.status).toBe(200);
  });

  // Ticket T3: Weekly Schedules CRUD, validation, ordering, and teacher scoping
  test('T3 Schedules CRUD, startTime < endTime validation, archived guard, and teacher scoping', async () => {
    const { createUser } = await import('./lib/auth');
    const suffix = Date.now().toString().slice(-5);
    const [activeSem] = await db.select().from(semesters).where(eq(semesters.is_active, true)).limit(1);
    const [archivedSem] = await db.select().from(semesters).where(eq(semesters.is_active, false)).limit(1);

    const admin = await createUser(`sch-adm-${suffix}`, 'AdminPass123!', db, { role: 'ADMIN', displayName: 'Sch Admin' });
    const t1 = await createUser(`sch-t1-${suffix}`, 'TeachPass123!', db, { role: 'TEACHER', displayName: 'Guru Satu' });
    const t2 = await createUser(`sch-t2-${suffix}`, 'TeachPass123!', db, { role: 'TEACHER', displayName: 'Guru Dua' });

    const [cls1] = await db.insert(classrooms).values({
      semester_id: activeSem.id,
      name: `8.SCH1-${suffix}`,
      subject: 'Informatika',
      grade_level: 8,
      teacher_id: t1.id,
    }).returning();
    const [cls2] = await db.insert(classrooms).values({
      semester_id: activeSem.id,
      name: `8.SCH2-${suffix}`,
      subject: 'Informatika',
      grade_level: 8,
      teacher_id: t2.id,
    }).returning();
    const [archCls] = await db.insert(classrooms).values({
      semester_id: archivedSem.id,
      name: `8.SCHA-${suffix}`,
      subject: 'Informatika',
      grade_level: 8,
      teacher_id: t1.id,
    }).returning();

    const postReq = (body: unknown) =>
      new Request('http://localhost/api/schedules', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });

    // Invalid dayOfWeek (0 and 7)
    expect((await createSchedule({ locals: { runtime: { env: { TMS_DB: d1 } }, user: t1 }, request: postReq({ classroomId: cls1.id, dayOfWeek: 0, startTime: '07:30', endTime: '09:00' }) } as any)).status).toBe(400);
    expect((await createSchedule({ locals: { runtime: { env: { TMS_DB: d1 } }, user: t1 }, request: postReq({ classroomId: cls1.id, dayOfWeek: 7, startTime: '07:30', endTime: '09:00' }) } as any)).status).toBe(400);

    // Invalid time format
    expect((await createSchedule({ locals: { runtime: { env: { TMS_DB: d1 } }, user: t1 }, request: postReq({ classroomId: cls1.id, dayOfWeek: 1, startTime: '7:30', endTime: '09:00' }) } as any)).status).toBe(400);

    // startTime >= endTime rejected
    expect((await createSchedule({ locals: { runtime: { env: { TMS_DB: d1 } }, user: t1 }, request: postReq({ classroomId: cls1.id, dayOfWeek: 1, startTime: '09:00', endTime: '08:00' }) } as any)).status).toBe(400);
    expect((await createSchedule({ locals: { runtime: { env: { TMS_DB: d1 } }, user: t1 }, request: postReq({ classroomId: cls1.id, dayOfWeek: 1, startTime: '08:00', endTime: '08:00' }) } as any)).status).toBe(400);

    // Non-owner teacher blocked -> 403
    expect((await createSchedule({ locals: { runtime: { env: { TMS_DB: d1 } }, user: t2 }, request: postReq({ classroomId: cls1.id, dayOfWeek: 1, startTime: '07:30', endTime: '09:00' }) } as any)).status).toBe(403);

    // Archived semester blocked -> 403 SEMESTER_ARCHIVED
    const archCreate = await createSchedule({
      locals: { runtime: { env: { TMS_DB: d1 } }, user: admin },
      request: postReq({ classroomId: archCls.id, dayOfWeek: 2, startTime: '07:30', endTime: '09:00' }),
    } as any);
    expect(archCreate.status).toBe(403);
    expect(((await archCreate.json()) as any).code).toBe('SEMESTER_ARCHIVED');

    // Admin creates schedule for t1's class -> teacher_id must be set to t1.id
    const sLateRes = await createSchedule({
      locals: { runtime: { env: { TMS_DB: d1 } }, user: admin },
      request: postReq({ classroomId: cls1.id, dayOfWeek: 3, startTime: '10:00', endTime: '11:30' }),
    } as any);
    expect(sLateRes.status).toBe(201);
    const sLate = (await sLateRes.json()) as any;
    expect(sLate.teacherId).toBe(t1.id);
    expect(sLate.displayName).toBe('Guru Satu');

    const sEarlyRes = await createSchedule({
      locals: { runtime: { env: { TMS_DB: d1 } }, user: t1 },
      request: postReq({ classroomId: cls1.id, dayOfWeek: 1, startTime: '07:30', endTime: '09:00' }),
    } as any);
    expect(sEarlyRes.status).toBe(201);
    const sEarly = (await sEarlyRes.json()) as any;

    const sOtherRes = await createSchedule({
      locals: { runtime: { env: { TMS_DB: d1 } }, user: t2 },
      request: postReq({ classroomId: cls2.id, dayOfWeek: 2, startTime: '08:00', endTime: '09:30' }),
    } as any);
    expect(sOtherRes.status).toBe(201);
    const sOther = (await sOtherRes.json()) as any;

    // TEACHER only sees own schedules, ordered day_of_week ASC, start_time ASC
    const t1ListRes = await getSchedules({
      locals: { runtime: { env: { TMS_DB: d1 } }, user: t1 },
      url: new URL('http://localhost/api/schedules'),
    } as any);
    expect(t1ListRes.status).toBe(200);
    const t1List = (await t1ListRes.json()) as any[];
    expect(t1List.map((r) => r.id)).toEqual([sEarly.id, sLate.id]);

    // ADMIN sees all and can filter by teacherId
    const admAllRes = await getSchedules({
      locals: { runtime: { env: { TMS_DB: d1 } }, user: admin },
      url: new URL('http://localhost/api/schedules'),
    } as any);
    expect(admAllRes.status).toBe(200);
    const admAll = (await admAllRes.json()) as any[];
    expect(admAll.some((r) => r.id === sEarly.id)).toBe(true);
    expect(admAll.some((r) => r.id === sOther.id)).toBe(true);

    const admFilteredRes = await getSchedules({
      locals: { runtime: { env: { TMS_DB: d1 } }, user: admin },
      url: new URL(`http://localhost/api/schedules?teacherId=${t2.id}`),
    } as any);
    const admFiltered = (await admFilteredRes.json()) as any[];
    expect(admFiltered.every((r) => r.teacherId === t2.id)).toBe(true);
    expect(admFiltered.some((r) => r.id === sOther.id)).toBe(true);

    // DELETE guards: non-owner -> 403, archived -> 403, owner -> 200
    expect((await deleteSchedule({ params: { id: String(sEarly.id) }, locals: { runtime: { env: { TMS_DB: d1 } }, user: t2 } } as any)).status).toBe(403);

    const [archSch] = await db.insert(schedules).values({
      teacher_id: t1.id,
      classroom_id: archCls.id,
      day_of_week: 4,
      start_time: '07:30',
      end_time: '09:00',
    }).returning();
    const archDel = await deleteSchedule({
      params: { id: String(archSch.id) },
      locals: { runtime: { env: { TMS_DB: d1 } }, user: admin },
    } as any);
    expect(archDel.status).toBe(403);
    expect(((await archDel.json()) as any).code).toBe('SEMESTER_ARCHIVED');

    expect((await deleteSchedule({ params: { id: String(sEarly.id) }, locals: { runtime: { env: { TMS_DB: d1 } }, user: t1 } } as any)).status).toBe(200);
  });

  // Ticket T3: Exception-based attendance (Default H), deletion on revert, and semester summary math
  test('T3 Exception-based attendance stores only S/I/A, deletes reverted H, validates enrollment, and computes summary', async () => {
    const { createUser } = await import('./lib/auth');
    const suffix = Date.now().toString().slice(-5);
    const [activeSem] = await db.select().from(semesters).where(eq(semesters.is_active, true)).limit(1);
    const [archivedSem] = await db.select().from(semesters).where(eq(semesters.is_active, false)).limit(1);

    const teacher = await createUser(`att-t-${suffix}`, 'TeachPass123!', db, { role: 'TEACHER' });
    const otherTeacher = await createUser(`att-o-${suffix}`, 'TeachPass123!', db, { role: 'TEACHER' });
    const [cls] = await db.insert(classrooms).values({
      semester_id: activeSem.id,
      name: `8.ATT-${suffix}`,
      subject: 'Informatika',
      grade_level: 8,
      teacher_id: teacher.id,
    }).returning();
    const [archCls] = await db.insert(classrooms).values({
      semester_id: archivedSem.id,
      name: `8.ATTA-${suffix}`,
      subject: 'Informatika',
      grade_level: 8,
      teacher_id: teacher.id,
    }).returning();

    const [stu1] = await db.insert(students).values({ nis: `A1${suffix}`, name: 'Agus' }).returning();
    const [stu2] = await db.insert(students).values({ nis: `A2${suffix}`, name: 'Bima' }).returning();
    const [stu3] = await db.insert(students).values({ nis: `A3${suffix}`, name: 'Citra' }).returning();
    const [outsider] = await db.insert(students).values({ nis: `AX${suffix}`, name: 'Outsider' }).returning();

    await db.insert(enrollments).values([
      { classroom_id: cls.id, student_id: stu1.id, attendance_number: 1 },
      { classroom_id: cls.id, student_id: stu2.id, attendance_number: 2 },
      { classroom_id: cls.id, student_id: stu3.id, attendance_number: 3 },
    ]);

    const putReq = (body: unknown) =>
      new Request(`http://localhost/api/classrooms/${cls.id}/attendance`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });

    // Initial GET defaults all enrolled students to H, totalMeetings 0
    const initRes = await getAttendance({
      params: { id: String(cls.id) },
      locals: { runtime: { env: { TMS_DB: d1 } }, user: teacher },
      url: new URL(`http://localhost/api/classrooms/${cls.id}/attendance?date=2026-12-10`),
    } as any);
    expect(initRes.status).toBe(200);
    const initData = (await initRes.json()) as any;
    expect(initData.totalMeetings).toBe(0);
    expect(initData.roster.every((r: any) => r.status === 'H')).toBe(true);

    // Non-owner blocked -> 403
    expect(
      (await getAttendance({
        params: { id: String(cls.id) },
        locals: { runtime: { env: { TMS_DB: d1 } }, user: otherTeacher },
        url: new URL(`http://localhost/api/classrooms/${cls.id}/attendance?date=2026-12-10`),
      } as any)).status,
    ).toBe(403);

    // Invalid date -> 400
    expect(
      (await putAttendance({
        params: { id: String(cls.id) },
        locals: { runtime: { env: { TMS_DB: d1 } }, user: teacher },
        request: putReq({ meetingDate: '2026-02-30', records: [] }),
      } as any)).status,
    ).toBe(400);

    // Non-enrolled student -> 400
    expect(
      (await putAttendance({
        params: { id: String(cls.id) },
        locals: { runtime: { env: { TMS_DB: d1 } }, user: teacher },
        request: putReq({
          meetingDate: '2026-12-10',
          records: [{ studentId: outsider.id, status: 'S', note: 'Nope' }],
        }),
      } as any)).status,
    ).toBe(400);

    // Archived semester write blocked -> 403 SEMESTER_ARCHIVED
    const archPut = await putAttendance({
      params: { id: String(archCls.id) },
      locals: { runtime: { env: { TMS_DB: d1 } }, user: teacher },
      request: putReq({ meetingDate: '2026-12-10', records: [] }),
    } as any);
    expect(archPut.status).toBe(403);
    expect(((await archPut.json()) as any).code).toBe('SEMESTER_ARCHIVED');

    // Save 1 H, 1 S, 1 A on 2026-12-10 -> ONLY 2 exception rows in D1
    const save1 = await putAttendance({
      params: { id: String(cls.id) },
      locals: { runtime: { env: { TMS_DB: d1 } }, user: teacher },
      request: putReq({
        meetingDate: '2026-12-10',
        records: [
          { studentId: stu1.id, status: 'H' },
          { studentId: stu2.id, status: 'S', note: 'Demam' },
          { studentId: stu3.id, status: 'A', note: 'Tanpa keterangan' },
        ],
      }),
    } as any);
    expect(save1.status).toBe(200);

    const rowsAfterSave1 = await db
      .select()
      .from(attendanceRecords)
      .where(and(eq(attendanceRecords.classroom_id, cls.id), eq(attendanceRecords.meeting_date, '2026-12-10')));
    expect(rowsAfterSave1).toHaveLength(2);
    expect(rowsAfterSave1.find((r) => r.student_id === stu1.id)).toBeUndefined();
    expect(rowsAfterSave1.find((r) => r.student_id === stu2.id)?.status).toBe('S');
    expect(rowsAfterSave1.find((r) => r.student_id === stu2.id)?.note).toBe('Demam');
    expect(rowsAfterSave1.find((r) => r.student_id === stu3.id)?.status).toBe('A');

    // Revert stu2 back to H -> exception row must be DELETED
    const save2 = await putAttendance({
      params: { id: String(cls.id) },
      locals: { runtime: { env: { TMS_DB: d1 } }, user: teacher },
      request: putReq({
        meetingDate: '2026-12-10',
        records: [{ studentId: stu2.id, status: 'H' }],
      }),
    } as any);
    expect(save2.status).toBe(200);

    const rowsAfterRevert = await db
      .select()
      .from(attendanceRecords)
      .where(and(eq(attendanceRecords.classroom_id, cls.id), eq(attendanceRecords.meeting_date, '2026-12-10')));
    expect(rowsAfterRevert).toHaveLength(1);
    expect(rowsAfterRevert[0].student_id).toBe(stu3.id);

    // Add teaching_log on 2026-12-12 and I exception on 2026-12-15
    await db.insert(teachingLogs).values({
      classroom_id: cls.id,
      teacher_id: teacher.id,
      meeting_date: '2026-12-12',
      topic_covered: 'Algoritma dasar',
      created_at: Date.now(),
    });
    await putAttendance({
      params: { id: String(cls.id) },
      locals: { runtime: { env: { TMS_DB: d1 } }, user: teacher },
      request: putReq({
        meetingDate: '2026-12-15',
        records: [{ studentId: stu2.id, status: 'I', note: 'Lomba' }],
      }),
    } as any);

    const summaryRes = await getAttendance({
      params: { id: String(cls.id) },
      locals: { runtime: { env: { TMS_DB: d1 } }, user: teacher },
      url: new URL(`http://localhost/api/classrooms/${cls.id}/attendance?date=2026-12-15`),
    } as any);
    expect(summaryRes.status).toBe(200);
    const summaryData = (await summaryRes.json()) as any;
    expect(summaryData.recordedDates).toEqual(['2026-12-15', '2026-12-12', '2026-12-10']);
    expect(summaryData.totalMeetings).toBe(3);

    const byId = new Map<number, any>(summaryData.roster.map((r: any) => [r.studentId, r]));
    expect(byId.get(stu1.id).summary).toEqual({ totalMeetings: 3, H: 3, S: 0, I: 0, A: 0 });
    expect(byId.get(stu2.id).summary).toEqual({ totalMeetings: 3, H: 2, S: 0, I: 1, A: 0 });
    expect(byId.get(stu3.id).summary).toEqual({ totalMeetings: 3, H: 2, S: 0, I: 0, A: 1 });
  });

  // Ticket T3: Teaching Logs CRUD, TP scope validation, archived guard, and Parallel Class Progress scoping
  test('T3 Teaching logs CRUD, INVALID_TP_SCOPE validation, archived guard, and parallel progress board scoping', async () => {
    const { createUser } = await import('./lib/auth');
    const suffix = Date.now().toString().slice(-5);
    const [activeSem] = await db.select().from(semesters).where(eq(semesters.is_active, true)).limit(1);
    const [archivedSem] = await db.select().from(semesters).where(eq(semesters.is_active, false)).limit(1);

    const admin = await createUser(`jrn-adm-${suffix}`, 'AdminPass123!', db, { role: 'ADMIN', displayName: 'Jrn Admin' });
    const t1 = await createUser(`jrn-t1-${suffix}`, 'TeachPass123!', db, { role: 'TEACHER', displayName: 'Guru Alpha' });
    const t2 = await createUser(`jrn-t2-${suffix}`, 'TeachPass123!', db, { role: 'TEACHER', displayName: 'Guru Beta' });

    const [cls1] = await db.insert(classrooms).values({
      semester_id: activeSem.id,
      name: `8.J1-${suffix}`,
      subject: 'Informatika',
      grade_level: 8,
      teacher_id: t1.id,
    }).returning();
    const [cls2] = await db.insert(classrooms).values({
      semester_id: activeSem.id,
      name: `8.J2-${suffix}`,
      subject: 'Informatika',
      grade_level: 8,
      teacher_id: t2.id,
    }).returning();
    const [archCls] = await db.insert(classrooms).values({
      semester_id: archivedSem.id,
      name: `8.JA-${suffix}`,
      subject: 'Informatika',
      grade_level: 8,
      teacher_id: t1.id,
    }).returning();

    const [tpValid] = await db.insert(learningObjectives).values({
      semester_id: activeSem.id,
      grade_level: 8,
      code: `TP-8J-${suffix}`,
      element: 'AP',
      description: 'Algoritma & Pemrograman',
      kktp: 75,
      created_by: admin.id,
    }).returning();
    const [tpWrongGrade] = await db.insert(learningObjectives).values({
      semester_id: activeSem.id,
      grade_level: 7,
      code: `TP-7J-${suffix}`,
      element: 'BK',
      description: 'Kelas 7 TP',
      kktp: 75,
      created_by: admin.id,
    }).returning();
    const [tpWrongSem] = await db.insert(learningObjectives).values({
      semester_id: archivedSem.id,
      grade_level: 8,
      code: `TP-8A-${suffix}`,
      element: 'SK',
      description: 'Archived Sem TP',
      kktp: 75,
      created_by: admin.id,
    }).returning();

    const mkReq = (method: string, body: unknown) =>
      new Request('http://localhost/api/teaching-logs', {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });

    // Wrong grade TP -> 400 INVALID_TP_SCOPE
    const badGradeRes = await createTeachingLog({
      locals: { runtime: { env: { TMS_DB: d1 } }, user: t1 },
      request: mkReq('POST', {
        classroomId: cls1.id,
        meetingDate: '2026-12-10',
        topicCovered: 'Test',
        tpId: tpWrongGrade.id,
      }),
    } as any);
    expect(badGradeRes.status).toBe(400);
    expect(((await badGradeRes.json()) as any).code).toBe('INVALID_TP_SCOPE');

    // Wrong semester TP -> 400 INVALID_TP_SCOPE
    const badSemRes = await createTeachingLog({
      locals: { runtime: { env: { TMS_DB: d1 } }, user: t1 },
      request: mkReq('POST', {
        classroomId: cls1.id,
        meetingDate: '2026-12-10',
        topicCovered: 'Test',
        tpId: tpWrongSem.id,
      }),
    } as any);
    expect(badSemRes.status).toBe(400);
    expect(((await badSemRes.json()) as any).code).toBe('INVALID_TP_SCOPE');

    // Nonexistent TP -> 400 INVALID_TP_SCOPE
    const badMissingRes = await createTeachingLog({
      locals: { runtime: { env: { TMS_DB: d1 } }, user: t1 },
      request: mkReq('POST', {
        classroomId: cls1.id,
        meetingDate: '2026-12-10',
        topicCovered: 'Test',
        tpId: 9999999,
      }),
    } as any);
    expect(badMissingRes.status).toBe(400);
    expect(((await badMissingRes.json()) as any).code).toBe('INVALID_TP_SCOPE');

    // Archived semester write blocked -> 403 SEMESTER_ARCHIVED
    const archLogRes = await createTeachingLog({
      locals: { runtime: { env: { TMS_DB: d1 } }, user: admin },
      request: mkReq('POST', {
        classroomId: archCls.id,
        meetingDate: '2026-12-10',
        topicCovered: 'Blocked',
      }),
    } as any);
    expect(archLogRes.status).toBe(403);
    expect(((await archLogRes.json()) as any).code).toBe('SEMESTER_ARCHIVED');

    // Create two valid logs for cls1
    const log1Res = await createTeachingLog({
      locals: { runtime: { env: { TMS_DB: d1 } }, user: t1 },
      request: mkReq('POST', {
        classroomId: cls1.id,
        meetingDate: '2026-12-08',
        topicCovered: 'Pertemuan Pertama',
        tpId: tpValid.id,
      }),
    } as any);
    expect(log1Res.status).toBe(201);
    const log1 = (await log1Res.json()) as any;
    expect(log1.tpCode).toBe(tpValid.code);
    expect(log1.teacherName).toBe('Guru Alpha');

    const log2Res = await createTeachingLog({
      locals: { runtime: { env: { TMS_DB: d1 } }, user: t1 },
      request: mkReq('POST', {
        classroomId: cls1.id,
        meetingDate: '2026-12-15',
        topicCovered: 'Pertemuan Kedua',
        tpId: tpValid.id,
        activeAssignmentNote: 'LKPD Percabangan',
      }),
    } as any);
    expect(log2Res.status).toBe(201);
    const log2 = (await log2Res.json()) as any;

    // Non-owner blocked on GET ?classroomId=
    expect(
      (await getTeachingLogs({
        locals: { runtime: { env: { TMS_DB: d1 } }, user: t2 },
        url: new URL(`http://localhost/api/teaching-logs?classroomId=${cls1.id}`),
      } as any)).status,
    ).toBe(403);

    // Owner GET returns DESC by meeting_date, id
    const clsLogsRes = await getTeachingLogs({
      locals: { runtime: { env: { TMS_DB: d1 } }, user: t1 },
      url: new URL(`http://localhost/api/teaching-logs?classroomId=${cls1.id}`),
    } as any);
    expect(clsLogsRes.status).toBe(200);
    const clsLogs = (await clsLogsRes.json()) as any[];
    expect(clsLogs.map((l) => l.id)).toEqual([log2.id, log1.id]);

    // PATCH re-validates TP scope -> 400 INVALID_TP_SCOPE
    const badPatch = await patchTeachingLog({
      params: { id: String(log1.id) },
      locals: { runtime: { env: { TMS_DB: d1 } }, user: t1 },
      request: mkReq('PATCH', { tpId: tpWrongGrade.id }),
    } as any);
    expect(badPatch.status).toBe(400);
    expect(((await badPatch.json()) as any).code).toBe('INVALID_TP_SCOPE');

    // Valid PATCH updates topic and unlinks TP
    const okPatch = await patchTeachingLog({
      params: { id: String(log1.id) },
      locals: { runtime: { env: { TMS_DB: d1 } }, user: t1 },
      request: mkReq('PATCH', { topicCovered: 'Pertemuan Pertama (Revisi)', tpId: null }),
    } as any);
    expect(okPatch.status).toBe(200);
    const patchedLog = (await okPatch.json()) as any;
    expect(patchedLog.topicCovered).toBe('Pertemuan Pertama (Revisi)');
    expect(patchedLog.tpId).toBeNull();

    // Parallel progress board scoping: TEACHER sees only own active-semester classes
    const t1ProgRes = await getTeachingLogs({
      locals: { runtime: { env: { TMS_DB: d1 } }, user: t1 },
      url: new URL('http://localhost/api/teaching-logs'),
    } as any);
    expect(t1ProgRes.status).toBe(200);
    const t1Prog = (await t1ProgRes.json()) as any[];
    expect(t1Prog.some((r) => r.classroomId === cls1.id)).toBe(true);
    expect(t1Prog.some((r) => r.classroomId === cls2.id)).toBe(false);
    expect(t1Prog.some((r) => r.classroomId === archCls.id)).toBe(false);
    const cls1Prog = t1Prog.find((r) => r.classroomId === cls1.id);
    expect(cls1Prog).toMatchObject({
      classroomId: cls1.id,
      name: cls1.name,
      gradeLevel: 8,
      teacherName: 'Guru Alpha',
      totalMeetings: 2,
      latestDate: '2026-12-15',
      latestTpCode: tpValid.code,
      latestTpElement: 'AP',
      latestTopic: 'Pertemuan Kedua',
      activeAssignmentNote: 'LKPD Percabangan',
    });

    // ADMIN sees both cls1 and cls2 (and not archived cls)
    const admProgRes = await getTeachingLogs({
      locals: { runtime: { env: { TMS_DB: d1 } }, user: admin },
      url: new URL('http://localhost/api/teaching-logs'),
    } as any);
    expect(admProgRes.status).toBe(200);
    const admProg = (await admProgRes.json()) as any[];
    expect(admProg.some((r) => r.classroomId === cls1.id)).toBe(true);
    expect(admProg.some((r) => r.classroomId === cls2.id)).toBe(true);
    expect(admProg.some((r) => r.classroomId === archCls.id)).toBe(false);

    // DELETE log
    expect((await deleteTeachingLog({ params: { id: String(log1.id) }, locals: { runtime: { env: { TMS_DB: d1 } }, user: t2 } } as any)).status).toBe(403);
    expect((await deleteTeachingLog({ params: { id: String(log1.id) }, locals: { runtime: { env: { TMS_DB: d1 } }, user: t1 } } as any)).status).toBe(200);
  });

  // Ticket T4: Assessment TP integration, DAILY_EXAM rule enforcement, and Matrix TP metadata
  test('T4 Assessments enforce DAILY_EXAM rules, TP scoping, and Matrix returns TP metadata + scoped tps', async () => {
    const { createUser } = await import('./lib/auth');
    const suffix = Date.now().toString().slice(-5);
    const [activeSem] = await db.select().from(semesters).where(eq(semesters.is_active, true)).limit(1);
    const [archivedSem] = await db.select().from(semesters).where(eq(semesters.is_active, false)).limit(1);
    const [cat] = await db.select().from(assessmentCategories).limit(1);

    const admin = await createUser(`t4-adm-${suffix}`, 'AdminPass123!', db, { role: 'ADMIN', displayName: 'T4 Admin' });
    const teacher = await createUser(`t4-tch-${suffix}`, 'TeachPass123!', db, { role: 'TEACHER', displayName: 'T4 Teacher' });

    const [cls] = await db.insert(classrooms).values({
      semester_id: activeSem.id,
      name: `8.T4-${suffix}`,
      subject: 'Informatika',
      grade_level: 8,
      teacher_id: teacher.id,
    }).returning();

    const [tpA] = await db.insert(learningObjectives).values({
      semester_id: activeSem.id,
      grade_level: 8,
      code: `INF-8.B-${suffix}`,
      element: 'BK',
      description: 'Berpikir Komputasional',
      kktp: 75,
      created_by: admin.id,
    }).returning();

    const [tpB] = await db.insert(learningObjectives).values({
      semester_id: activeSem.id,
      grade_level: 8,
      code: `INF-8.A-${suffix}`,
      element: 'AP',
      description: 'Algoritma dan Pemrograman',
      kktp: 80,
      created_by: admin.id,
    }).returning();

    const [tpWrongGrade] = await db.insert(learningObjectives).values({
      semester_id: activeSem.id,
      grade_level: 9,
      code: `INF-9.X-${suffix}`,
      element: 'SK',
      description: 'Wrong Grade TP',
      kktp: 75,
      created_by: admin.id,
    }).returning();

    const [tpWrongSem] = await db.insert(learningObjectives).values({
      semester_id: archivedSem.id,
      grade_level: 8,
      code: `INF-8.OLD-${suffix}`,
      element: 'JKI',
      description: 'Wrong Semester TP',
      kktp: 75,
      created_by: admin.id,
    }).returning();

    const mkReq = (method: string, body: unknown) =>
      new Request('http://localhost/api/assessments', {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });

    // DAILY_EXAM without tpId -> 400 DAILY_EXAM_REQUIRES_TP
    const missingTpRes = await createAssessment({
      locals: { runtime: { env: { TMS_DB: d1 } }, user: teacher },
      request: mkReq('POST', {
        classroom_id: cls.id,
        category_id: cat.id,
        title: `UH Tanpa TP ${suffix}`,
        max_score: 100,
        passing_score: 75,
        kind: 'DAILY_EXAM',
      }),
    } as any);
    expect(missingTpRes.status).toBe(400);
    expect(((await missingTpRes.json()) as any).code).toBe('DAILY_EXAM_REQUIRES_TP');

    // Out-of-scope tpId (wrong grade, wrong semester, nonexistent) -> 400 INVALID_TP_SCOPE
    for (const badTpId of [tpWrongGrade.id, tpWrongSem.id, 9999999]) {
      const badRes = await createAssessment({
        locals: { runtime: { env: { TMS_DB: d1 } }, user: teacher },
        request: mkReq('POST', {
          classroom_id: cls.id,
          category_id: cat.id,
          title: `Bad TP ${badTpId}-${suffix}`,
          max_score: 100,
          passing_score: 75,
          tpId: badTpId,
          kind: 'TASK',
        }),
      } as any);
      expect(badRes.status).toBe(400);
      expect(((await badRes.json()) as any).code).toBe('INVALID_TP_SCOPE');
    }

    // Multiple TASKs on same TP -> 201
    const task1Res = await createAssessment({
      locals: { runtime: { env: { TMS_DB: d1 } }, user: teacher },
      request: mkReq('POST', {
        classroom_id: cls.id,
        category_id: cat.id,
        title: `Tugas 1-${suffix}`,
        max_score: 100,
        passing_score: 75,
        tpId: tpA.id,
        kind: 'TASK',
      }),
    } as any);
    expect(task1Res.status).toBe(201);
    const task1 = (await task1Res.json()) as any;
    expect(task1.tpId).toBe(tpA.id);
    expect(task1.kind).toBe('TASK');

    const task2Res = await createAssessment({
      locals: { runtime: { env: { TMS_DB: d1 } }, user: teacher },
      request: mkReq('POST', {
        classroom_id: cls.id,
        category_id: cat.id,
        title: `Tugas 2-${suffix}`,
        max_score: 100,
        passing_score: 75,
        tpId: tpA.id,
        kind: 'TASK',
      }),
    } as any);
    expect(task2Res.status).toBe(201);
    const task2 = (await task2Res.json()) as any;

    // 1st DAILY_EXAM on tpA -> 201
    const uh1Res = await createAssessment({
      locals: { runtime: { env: { TMS_DB: d1 } }, user: teacher },
      request: mkReq('POST', {
        classroom_id: cls.id,
        category_id: cat.id,
        title: `UH 1-${suffix}`,
        max_score: 100,
        passing_score: 75,
        tpId: tpA.id,
        kind: 'DAILY_EXAM',
      }),
    } as any);
    expect(uh1Res.status).toBe(201);
    const uh1 = (await uh1Res.json()) as any;
    expect(uh1.kind).toBe('DAILY_EXAM');

    // 2nd DAILY_EXAM on same tpA -> 409 DAILY_EXAM_ALREADY_EXISTS
    const uh2Res = await createAssessment({
      locals: { runtime: { env: { TMS_DB: d1 } }, user: teacher },
      request: mkReq('POST', {
        classroom_id: cls.id,
        category_id: cat.id,
        title: `UH 2-${suffix}`,
        max_score: 100,
        passing_score: 75,
        tpId: tpA.id,
        kind: 'DAILY_EXAM',
      }),
    } as any);
    expect(uh2Res.status).toBe(409);
    const uh2Body = (await uh2Res.json()) as any;
    expect(uh2Body.code).toBe('DAILY_EXAM_ALREADY_EXISTS');
    expect(uh2Body.message).toBe('TP ini sudah memiliki Ulangan Harian di kelas ini');

    // PATCH: promoting task2 to DAILY_EXAM on tpA -> 409 DAILY_EXAM_ALREADY_EXISTS
    const promoteConflictRes = await patchAssessment({
      params: { id: String(task2.id) },
      locals: { runtime: { env: { TMS_DB: d1 } }, user: teacher },
      request: mkReq('PATCH', { kind: 'DAILY_EXAM' }),
    } as any);
    expect(promoteConflictRes.status).toBe(409);
    expect(((await promoteConflictRes.json()) as any).code).toBe('DAILY_EXAM_ALREADY_EXISTS');

    // PATCH: clearing tpId on uh1 -> 400 DAILY_EXAM_REQUIRES_TP
    const clearTpRes = await patchAssessment({
      params: { id: String(uh1.id) },
      locals: { runtime: { env: { TMS_DB: d1 } }, user: teacher },
      request: mkReq('PATCH', { tpId: null }),
    } as any);
    expect(clearTpRes.status).toBe(400);
    expect(((await clearTpRes.json()) as any).code).toBe('DAILY_EXAM_REQUIRES_TP');

    // PATCH: moving task2 to out-of-scope tpWrongGrade -> 400 INVALID_TP_SCOPE
    const badPatchTpRes = await patchAssessment({
      params: { id: String(task2.id) },
      locals: { runtime: { env: { TMS_DB: d1 } }, user: teacher },
      request: mkReq('PATCH', { tpId: tpWrongGrade.id }),
    } as any);
    expect(badPatchTpRes.status).toBe(400);
    expect(((await badPatchTpRes.json()) as any).code).toBe('INVALID_TP_SCOPE');

    // PATCH: moving task2 to valid tpB as DAILY_EXAM succeeds
    const validPatchRes = await patchAssessment({
      params: { id: String(task2.id) },
      locals: { runtime: { env: { TMS_DB: d1 } }, user: teacher },
      request: mkReq('PATCH', { tpId: tpB.id, kind: 'DAILY_EXAM' }),
    } as any);
    expect(validPatchRes.status).toBe(200);
    const patchedTask2 = (await validPatchRes.json()) as any;
    expect(patchedTask2.tpId).toBe(tpB.id);
    expect(patchedTask2.kind).toBe('DAILY_EXAM');

    // GET /api/classrooms/[id]/matrix returns joined TP info + scoped tps ordered by code ASC
    const matrixRes = await getMatrix({
      params: { id: String(cls.id) },
      locals: { runtime: { env: { TMS_DB: d1 } }, user: teacher },
    } as any);
    expect(matrixRes.status).toBe(200);
    const matrix = (await matrixRes.json()) as any;

    expect(Array.isArray(matrix.tps)).toBe(true);
    const matrixTpCodes = matrix.tps.map((t: any) => t.code);
    expect(matrixTpCodes).toContain(tpA.code);
    expect(matrixTpCodes).toContain(tpB.code);
    expect(matrixTpCodes).not.toContain(tpWrongGrade.code);
    expect(matrixTpCodes).not.toContain(tpWrongSem.code);
    expect(matrixTpCodes.indexOf(tpB.code)).toBeLessThan(matrixTpCodes.indexOf(tpA.code));

    const matrixUh1 = matrix.assessments.find((a: any) => a.id === uh1.id);
    expect(matrixUh1).toMatchObject({
      tpId: tpA.id,
      kind: 'DAILY_EXAM',
      tpCode: tpA.code,
      tpElement: 'BK',
      tpDescription: 'Berpikir Komputasional',
      tpKktp: 75,
      category_weight: cat.weight,
    });
  });

  // Ticket T5: MGMP Quiz Templates CRUD, clone, TEMPLATE_IN_USE guard, public entry/submit, remedial sync, and manual grading
  test('T5 Quiz Engine end-to-end: templates, clone, public gates, scoring, remedial cap, and manual grading', async () => {
    const { createUser } = await import('./lib/auth');
    const suffix = Date.now().toString().slice(-5);
    const [activeSem] = await db.select().from(semesters).where(eq(semesters.is_active, true)).limit(1);
    const [cat] = await db.select().from(assessmentCategories).limit(1);

    const t1 = await createUser(`q5-t1-${suffix}`, 'TeachPass123!', db, { role: 'TEACHER', displayName: 'Guru Q1' });
    const t2 = await createUser(`q5-t2-${suffix}`, 'TeachPass123!', db, { role: 'TEACHER', displayName: 'Guru Q2' });

    const [cls] = await db.insert(classrooms).values({
      semester_id: activeSem.id,
      name: `8.Q5-${suffix}`,
      subject: 'Informatika',
      grade_level: 8,
      teacher_id: t1.id,
    }).returning();

    const [otherCls] = await db.insert(classrooms).values({
      semester_id: activeSem.id,
      name: `8.Q5O-${suffix}`,
      subject: 'Informatika',
      grade_level: 8,
      teacher_id: t2.id,
    }).returning();

    const [asm] = await db.insert(assessments).values({
      classroom_id: cls.id,
      category_id: cat.id,
      title: `Kuis Ledger ${suffix}`,
      passing_score: 75,
      max_score: 100,
      order_index: 1,
      kind: 'TASK',
    }).returning();

    const [asmShort] = await db.insert(assessments).values({
      classroom_id: cls.id,
      category_id: cat.id,
      title: `Kuis Esai ${suffix}`,
      passing_score: 75,
      max_score: 100,
      order_index: 2,
      kind: 'TASK',
    }).returning();

    const [stuValid] = await db.insert(students).values({
      nis: `Q51${suffix}`,
      name: 'Siswa Valid',
      birth_date: '15082012',
    }).returning();

    const [stuNoDob] = await db.insert(students).values({
      nis: `Q52${suffix}`,
      name: 'Siswa Tanpa DOB',
      birth_date: null,
    }).returning();

    const [stuOutsider] = await db.insert(students).values({
      nis: `Q53${suffix}`,
      name: 'Siswa Kelas Lain',
      birth_date: '01012012',
    }).returning();

    const [stuNoPrior] = await db.insert(students).values({
      nis: `Q54${suffix}`,
      name: 'Siswa Remedial Baru',
      birth_date: '20052012',
    }).returning();

    await db.insert(enrollments).values([
      { classroom_id: cls.id, student_id: stuValid.id, attendance_number: 1 },
      { classroom_id: cls.id, student_id: stuNoDob.id, attendance_number: 2 },
      { classroom_id: cls.id, student_id: stuNoPrior.id, attendance_number: 3 },
      { classroom_id: otherCls.id, student_id: stuOutsider.id, attendance_number: 1 },
    ]);

    const jsonReq = (method: string, url: string, body: unknown) =>
      new Request(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });

    // 1. Create objective-only shared template
    const objQuestions = [
      {
        id: 'mc1',
        type: 'mc',
        prompt: '1 + 1 = ?',
        points: 50,
        options: [
          { id: 'a', text: '2' },
          { id: 'b', text: '3' },
        ],
        correctOptionId: 'a',
      },
      {
        id: 'ms1',
        type: 'ms',
        prompt: 'Pilih bilangan genap',
        points: 50,
        options: [
          { id: 'e2', text: '2' },
          { id: 'e4', text: '4' },
          { id: 'o3', text: '3' },
        ],
        correctOptionIds: ['e2', 'e4'],
      },
    ];

    const createTplRes = await createQuizTemplate({
      locals: { runtime: { env: { TMS_DB: d1 } }, user: t1 },
      request: jsonReq('POST', 'http://localhost/api/quizzes/templates', {
        title: `Template Obj ${suffix}`,
        gradeLevel: 8,
        isShared: true,
        questions: objQuestions,
      }),
    } as any);
    expect(createTplRes.status).toBe(201);
    const tplObj = (await createTplRes.json()) as any;
    expect(tplObj.hasShortAnswer).toBe(false);

    // Non-owner cannot PATCH or DELETE t1's template
    expect(
      (await patchQuizTemplate({
        params: { id: String(tplObj.id) },
        locals: { runtime: { env: { TMS_DB: d1 } }, user: t2 },
        request: jsonReq('PATCH', `http://localhost/api/quizzes/templates/${tplObj.id}`, { title: 'Hacked' }),
      } as any)).status,
    ).toBe(403);
    expect(
      (await deleteQuizTemplate({
        params: { id: String(tplObj.id) },
        locals: { runtime: { env: { TMS_DB: d1 } }, user: t2 },
      } as any)).status,
    ).toBe(403);

    // t2 sees shared template in GET and can clone it
    const t2ListRes = await getQuizTemplates({
      locals: { runtime: { env: { TMS_DB: d1 } }, user: t2 },
      url: new URL('http://localhost/api/quizzes/templates?gradeLevel=8'),
    } as any);
    expect(t2ListRes.status).toBe(200);
    const t2List = (await t2ListRes.json()) as any[];
    expect(t2List.some((t) => t.id === tplObj.id)).toBe(true);

    const cloneRes = await cloneQuizTemplate({
      params: { id: String(tplObj.id) },
      locals: { runtime: { env: { TMS_DB: d1 } }, user: t2 },
      request: new Request(`http://localhost/api/quizzes/templates/${tplObj.id}/clone`, { method: 'POST' }),
    } as any);
    expect(cloneRes.status).toBe(201);
    const clonedTpl = (await cloneRes.json()) as any;
    expect(clonedTpl.createdBy).toBe(t2.id);
    expect(clonedTpl.isShared).toBe(false);
    expect(clonedTpl.title).toContain('(Salinan)');

    // 2. Assign tplObj to cls linked to asm
    const assignRes = await createQuizAssignment({
      locals: { runtime: { env: { TMS_DB: d1 } }, user: t1 },
      request: jsonReq('POST', 'http://localhost/api/quizzes/assignments', {
        templateId: tplObj.id,
        classroomId: cls.id,
        assessmentId: asm.id,
        accessToken: 'ab12cd',
        isRemedial: false,
      }),
    } as any);
    expect(assignRes.status).toBe(201);
    const assignment = (await assignRes.json()) as any;
    expect(assignment.accessToken).toBe('AB12CD');
    expect(assignment.assignmentCode).toHaveLength(8);

    // Deleting template in use -> 409 TEMPLATE_IN_USE
    const delInUseRes = await deleteQuizTemplate({
      params: { id: String(tplObj.id) },
      locals: { runtime: { env: { TMS_DB: d1 } }, user: t1 },
    } as any);
    expect(delInUseRes.status).toBe(409);
    expect(((await delInUseRes.json()) as any).code).toBe('TEMPLATE_IN_USE');

    // Deleting unused clone succeeds
    expect(
      (await deleteQuizTemplate({
        params: { id: String(clonedTpl.id) },
        locals: { runtime: { env: { TMS_DB: d1 } }, user: t2 },
      } as any)).status,
    ).toBe(200);

    // Assignment list scoped to teacher
    const t1AsgRes = await getQuizAssignments({
      locals: { runtime: { env: { TMS_DB: d1 } }, user: t1 },
      url: new URL('http://localhost/api/quizzes/assignments'),
    } as any);
    expect(t1AsgRes.status).toBe(200);
    expect(((await t1AsgRes.json()) as any[]).some((a) => a.id === assignment.id)).toBe(true);

    // 3. Public /enter security gates
    const code = assignment.assignmentCode;

    // Wrong token -> 401 INVALID_TOKEN
    const badTokRes = await publicQuizEnter({
      params: { code },
      locals: { runtime: { env: { TMS_DB: d1 } } },
      request: jsonReq('POST', `http://localhost/api/public/quiz/${code}/enter`, {
        nis: stuValid.nis,
        birthDate: '15082012',
        accessToken: 'WRONG1',
      }),
    } as any);
    expect(badTokRes.status).toBe(401);
    expect(badTokRes.headers.get('Cache-Control')).toBe('private, no-store');
    expect(((await badTokRes.json()) as any).code).toBe('INVALID_TOKEN');

    // Null DOB -> 403 DOB_NOT_CONFIGURED
    const noDobRes = await publicQuizEnter({
      params: { code },
      locals: { runtime: { env: { TMS_DB: d1 } } },
      request: jsonReq('POST', `http://localhost/api/public/quiz/${code}/enter`, {
        nis: stuNoDob.nis,
        birthDate: '15082012',
        accessToken: 'ab12cd',
      }),
    } as any);
    expect(noDobRes.status).toBe(403);
    expect(((await noDobRes.json()) as any).code).toBe('DOB_NOT_CONFIGURED');

    // Wrong DOB -> 401 INVALID_CREDENTIALS
    const badDobRes = await publicQuizEnter({
      params: { code },
      locals: { runtime: { env: { TMS_DB: d1 } } },
      request: jsonReq('POST', `http://localhost/api/public/quiz/${code}/enter`, {
        nis: stuValid.nis,
        birthDate: '01012011',
        accessToken: 'AB12CD',
      }),
    } as any);
    expect(badDobRes.status).toBe(401);
    expect(((await badDobRes.json()) as any).code).toBe('INVALID_CREDENTIALS');

    // Wrong class -> 403 NOT_ENROLLED
    const notEnrRes = await publicQuizEnter({
      params: { code },
      locals: { runtime: { env: { TMS_DB: d1 } } },
      request: jsonReq('POST', `http://localhost/api/public/quiz/${code}/enter`, {
        nis: stuOutsider.nis,
        birthDate: '01012012',
        accessToken: 'AB12CD',
      }),
    } as any);
    expect(notEnrRes.status).toBe(403);
    expect(((await notEnrRes.json()) as any).code).toBe('NOT_ENROLLED');

    // Valid /enter -> 200 with Cache-Control: private, no-store and ZERO answer keys
    const validEnterRes = await publicQuizEnter({
      params: { code },
      locals: { runtime: { env: { TMS_DB: d1 } } },
      request: jsonReq('POST', `http://localhost/api/public/quiz/${code}/enter`, {
        nis: stuValid.nis,
        birthDate: '15/08/2012',
        accessToken: 'ab12cd',
      }),
    } as any);
    expect(validEnterRes.status).toBe(200);
    expect(validEnterRes.headers.get('Cache-Control')).toBe('private, no-store');
    const enterText = await validEnterRes.text();
    expect(enterText).not.toContain('correctOptionId');
    expect(enterText).not.toContain('correctOptionIds');
    expect(enterText).not.toContain('correctPairs');
    expect(enterText).not.toContain('rubric');
    const enterJson = JSON.parse(enterText);
    expect(enterJson.alreadySubmitted).toBe(false);
    expect(enterJson.questions).toHaveLength(2);

    // 4. Close session -> 403 QUIZ_CLOSED, then reopen
    await patchQuizAssignment({
      params: { id: String(assignment.id) },
      locals: { runtime: { env: { TMS_DB: d1 } }, user: t1 },
      request: jsonReq('PATCH', `http://localhost/api/quizzes/assignments/${assignment.id}`, { isActive: false }),
    } as any);
    const closedRes = await publicQuizEnter({
      params: { code },
      locals: { runtime: { env: { TMS_DB: d1 } } },
      request: jsonReq('POST', `http://localhost/api/public/quiz/${code}/enter`, {
        nis: stuValid.nis,
        birthDate: '15082012',
        accessToken: 'AB12CD',
      }),
    } as any);
    expect(closedRes.status).toBe(403);
    expect(((await closedRes.json()) as any).code).toBe('QUIZ_CLOSED');
    await patchQuizAssignment({
      params: { id: String(assignment.id) },
      locals: { runtime: { env: { TMS_DB: d1 } }, user: t1 },
      request: jsonReq('PATCH', `http://localhost/api/quizzes/assignments/${assignment.id}`, { isActive: true }),
    } as any);

    // 5. Public /submit -> AUTO_GRADED + syncs scores (below KKM => is_remedial: true)
    const submitRes = await publicQuizSubmit({
      params: { code },
      locals: { runtime: { env: { TMS_DB: d1 } } },
      request: jsonReq('POST', `http://localhost/api/public/quiz/${code}/submit`, {
        nis: stuValid.nis,
        birthDate: '15082012',
        accessToken: 'AB12CD',
        answers: {
          mc1: 'a', // 50
          ms1: ['o3'], // wrong -> 0
        },
      }),
    } as any);
    expect(submitRes.status).toBe(200);
    expect(submitRes.headers.get('Cache-Control')).toBe('private, no-store');
    const subData = (await submitRes.json()) as any;
    expect(subData).toEqual({
      gradingStatus: 'AUTO_GRADED',
      finalScore: 50,
      objectiveScore: 50,
    });

    const [primaryLedger] = await db
      .select()
      .from(scores)
      .where(and(eq(scores.assessment_id, asm.id), eq(scores.student_id, stuValid.id)));
    expect(primaryLedger).toMatchObject({
      raw_score: 50,
      final_score: 50,
      is_remedial: true,
      remedial_score: null,
    });

    // Follow-up /enter shows alreadySubmitted: true without leaking answers
    const reEnterRes = await publicQuizEnter({
      params: { code },
      locals: { runtime: { env: { TMS_DB: d1 } } },
      request: jsonReq('POST', `http://localhost/api/public/quiz/${code}/enter`, {
        nis: stuValid.nis,
        birthDate: '15082012',
        accessToken: 'AB12CD',
      }),
    } as any);
    const reEnterText = await reEnterRes.text();
    expect(reEnterText).not.toContain('answers');
    const reEnterData = JSON.parse(reEnterText);
    expect(reEnterData.alreadySubmitted).toBe(true);
    expect(reEnterData.finalScore).toBe(50);

    // Duplicate /submit -> 409 ALREADY_SUBMITTED
    const dupRes = await publicQuizSubmit({
      params: { code },
      locals: { runtime: { env: { TMS_DB: d1 } } },
      request: jsonReq('POST', `http://localhost/api/public/quiz/${code}/submit`, {
        nis: stuValid.nis,
        birthDate: '15082012',
        accessToken: 'AB12CD',
        answers: { mc1: 'a', ms1: ['e2', 'e4'] },
      }),
    } as any);
    expect(dupRes.status).toBe(409);
    expect(((await dupRes.json()) as any).code).toBe('ALREADY_SUBMITTED');

    // 6. Remedial quiz assignment caps final_score at maxScoreCap (75)
    const remAsgRes = await createQuizAssignment({
      locals: { runtime: { env: { TMS_DB: d1 } }, user: t1 },
      request: jsonReq('POST', 'http://localhost/api/quizzes/assignments', {
        templateId: tplObj.id,
        classroomId: cls.id,
        assessmentId: asm.id,
        accessToken: 'REM777',
        isRemedial: true,
        maxScoreCap: 75,
      }),
    } as any);
    expect(remAsgRes.status).toBe(201);
    const remAsg = (await remAsgRes.json()) as any;

    // stuValid scores 100 on remedial -> ledger remedial_score=100, final_score capped at 75
    const remSubRes = await publicQuizSubmit({
      params: { code: remAsg.assignmentCode },
      locals: { runtime: { env: { TMS_DB: d1 } } },
      request: jsonReq('POST', `http://localhost/api/public/quiz/${remAsg.assignmentCode}/submit`, {
        nis: stuValid.nis,
        birthDate: '15082012',
        accessToken: 'REM777',
        answers: { mc1: 'a', ms1: ['e2', 'e4'] },
      }),
    } as any);
    expect(remSubRes.status).toBe(200);

    const [remLedger] = await db
      .select()
      .from(scores)
      .where(and(eq(scores.assessment_id, asm.id), eq(scores.student_id, stuValid.id)));
    expect(remLedger).toMatchObject({
      raw_score: 50,
      remedial_score: 100,
      final_score: 75,
      is_remedial: true,
    });

    // stuNoPrior had no prior score -> insert raw_score=0, remedial_score=100, final_score=75, is_remedial=true
    const remNewSubRes = await publicQuizSubmit({
      params: { code: remAsg.assignmentCode },
      locals: { runtime: { env: { TMS_DB: d1 } } },
      request: jsonReq('POST', `http://localhost/api/public/quiz/${remAsg.assignmentCode}/submit`, {
        nis: stuNoPrior.nis,
        birthDate: '20052012',
        accessToken: 'REM777',
        answers: { mc1: 'a', ms1: ['e2', 'e4'] },
      }),
    } as any);
    expect(remNewSubRes.status).toBe(200);

    const [remNewLedger] = await db
      .select()
      .from(scores)
      .where(and(eq(scores.assessment_id, asm.id), eq(scores.student_id, stuNoPrior.id)));
    expect(remNewLedger).toMatchObject({
      raw_score: 0,
      remedial_score: 100,
      final_score: 75,
      is_remedial: true,
    });

    // 7. Short-answer quiz enters PENDING_AI -> teacher grades -> GRADED & syncs scores
    const saTplRes = await createQuizTemplate({
      locals: { runtime: { env: { TMS_DB: d1 } }, user: t1 },
      request: jsonReq('POST', 'http://localhost/api/quizzes/templates', {
        title: `Template Esai ${suffix}`,
        gradeLevel: 8,
        isShared: false,
        questions: [
          {
            id: 'obj1',
            type: 'mc',
            prompt: 'RAM bersifat volatile?',
            points: 50,
            options: [
              { id: 'y', text: 'Benar' },
              { id: 'n', text: 'Salah' },
            ],
            correctOptionId: 'y',
          },
          {
            id: 'sa1',
            type: 'short_answer',
            prompt: 'Jelaskan fungsi RAM.',
            points: 50,
            rubric: 'SECRET_SA_RUBRIC_999',
          },
        ],
      }),
    } as any);
    expect(saTplRes.status).toBe(201);
    const saTpl = (await saTplRes.json()) as any;
    expect(saTpl.hasShortAnswer).toBe(true);

    const saAsgRes = await createQuizAssignment({
      locals: { runtime: { env: { TMS_DB: d1 } }, user: t1 },
      request: jsonReq('POST', 'http://localhost/api/quizzes/assignments', {
        templateId: saTpl.id,
        classroomId: cls.id,
        assessmentId: asmShort.id,
        accessToken: 'ESAI99',
      }),
    } as any);
    expect(saAsgRes.status).toBe(201);
    const saAsg = (await saAsgRes.json()) as any;

    // Public enter strips rubric
    const saEnterRes = await publicQuizEnter({
      params: { code: saAsg.assignmentCode },
      locals: { runtime: { env: { TMS_DB: d1 } } },
      request: jsonReq('POST', `http://localhost/api/public/quiz/${saAsg.assignmentCode}/enter`, {
        nis: stuValid.nis,
        birthDate: '15082012',
        accessToken: 'ESAI99',
      }),
    } as any);
    const saEnterText = await saEnterRes.text();
    expect(saEnterText).not.toContain('rubric');
    expect(saEnterText).not.toContain('SECRET_SA_RUBRIC_999');

    // Public submit -> PENDING_AI, finalScore null, no premature scores row
    const saSubRes = await publicQuizSubmit({
      params: { code: saAsg.assignmentCode },
      locals: { runtime: { env: { TMS_DB: d1 } } },
      request: jsonReq('POST', `http://localhost/api/public/quiz/${saAsg.assignmentCode}/submit`, {
        nis: stuValid.nis,
        birthDate: '15082012',
        accessToken: 'ESAI99',
        answers: { obj1: 'y', sa1: 'Menyimpan data sementara saat komputer aktif.' },
      }),
    } as any);
    expect(saSubRes.status).toBe(200);
    const saSubData = (await saSubRes.json()) as any;
    expect(saSubData).toEqual({
      gradingStatus: 'PENDING_AI',
      finalScore: null,
      objectiveScore: 50,
    });

    const beforeGradeScores = await db
      .select()
      .from(scores)
      .where(and(eq(scores.assessment_id, asmShort.id), eq(scores.student_id, stuValid.id)));
    expect(beforeGradeScores).toHaveLength(0);

    // Fetch results to get attempt ID
    const resultsRes = await getQuizAssignmentResults({
      params: { id: String(saAsg.id) },
      locals: { runtime: { env: { TMS_DB: d1 } }, user: t1 },
    } as any);
    expect(resultsRes.status).toBe(200);
    const resultsData = (await resultsRes.json()) as any;
    expect(resultsData.stats.pendingCount).toBe(1);
    const stuRow = resultsData.rows.find((r: any) => r.studentId === stuValid.id);
    expect(stuRow?.attempt?.gradingStatus).toBe('PENDING_AI');

    // Non-owner teacher cannot grade -> 403
    expect(
      (await gradeQuizAttempt({
        params: { id: String(stuRow.attempt.id) },
        locals: { runtime: { env: { TMS_DB: d1 } }, user: t2 },
        request: jsonReq('POST', `http://localhost/api/quizzes/attempts/${stuRow.attempt.id}/grade`, {
          shortAnswerScores: { sa1: 40 },
        }),
      } as any)).status,
    ).toBe(403);

    // Owner grades attempt -> GRADED, finalScore=90, syncs scores ledger
    const gradeRes = await gradeQuizAttempt({
      params: { id: String(stuRow.attempt.id) },
      locals: { runtime: { env: { TMS_DB: d1 } }, user: t1 },
      request: jsonReq('POST', `http://localhost/api/quizzes/attempts/${stuRow.attempt.id}/grade`, {
        shortAnswerScores: { sa1: 40 },
        feedback: 'Penjelasan tepat dan ringkas.',
      }),
    } as any);
    expect(gradeRes.status).toBe(200);
    const gradedData = (await gradeRes.json()) as any;
    expect(gradedData.gradingStatus).toBe('GRADED');
    expect(gradedData.objectiveScore).toBe(50);
    expect(gradedData.aiScore).toBe(40);
    expect(gradedData.finalScore).toBe(90);
    expect(gradedData.gradedAt).toBeTypeOf('number');
    expect(gradedData.ledgerSynced).toBe(true);

    const [afterGradeScore] = await db
      .select()
      .from(scores)
      .where(and(eq(scores.assessment_id, asmShort.id), eq(scores.student_id, stuValid.id)));
    expect(afterGradeScore).toMatchObject({
      raw_score: 90,
      final_score: 90,
      is_remedial: false,
    });

    const [attemptRow] = await db
      .select()
      .from(quizAttempts)
      .where(eq(quizAttempts.id, stuRow.attempt.id));
    expect(attemptRow.grading_status).toBe('GRADED');
    expect(attemptRow.final_score).toBe(90);
  });

  // Ticket T6: Privacy-hardened Student Self-Service Portal (/api/public/student-lookup)
  test('T6 Student lookup enforces NIS+DOB gates, computes scoped grades/TP/attendance/quizzes, and leaks ZERO peer or secret data', async () => {
    const { createUser } = await import('./lib/auth');
    const suffix = Date.now().toString().slice(-5);
    const [activeSem] = await db.select().from(semesters).where(eq(semesters.is_active, true)).limit(1);
    const [cat] = await db.select().from(assessmentCategories).limit(1);

    const teacher = await createUser(`t6-tch-${suffix}`, 'TeachPass123!', db, {
      role: 'TEACHER',
      displayName: 'Guru T6',
    });

    const [cls] = await db.insert(classrooms).values({
      semester_id: activeSem.id,
      name: `8.T6-${suffix}`,
      subject: 'Informatika',
      grade_level: 8,
      teacher_id: teacher.id,
    }).returning();

    const [tp1] = await db.insert(learningObjectives).values({
      semester_id: activeSem.id,
      grade_level: 8,
      code: `TP-T6-${suffix}`,
      element: 'BK',
      description: 'Dekomposisi masalah komputasional',
      kktp: 75,
      created_by: teacher.id,
    }).returning();

    const [asm1] = await db.insert(assessments).values({
      classroom_id: cls.id,
      category_id: cat.id,
      title: `Tugas BK ${suffix}`,
      passing_score: 75,
      max_score: 100,
      order_index: 1,
      tp_id: tp1.id,
      kind: 'TASK',
    }).returning();

    const [asm2] = await db.insert(assessments).values({
      classroom_id: cls.id,
      category_id: cat.id,
      title: `UH BK ${suffix}`,
      passing_score: 75,
      max_score: 100,
      order_index: 2,
      tp_id: tp1.id,
      kind: 'DAILY_EXAM',
    }).returning();

    const [stuA] = await db.insert(students).values({
      nis: `T6A${suffix}`,
      name: `Siswa Alpha ${suffix}`,
      birth_date: '15082012',
    }).returning();

    const [stuB] = await db.insert(students).values({
      nis: `T6B${suffix}`,
      name: `PEER_SECRET_NAME_${suffix}`,
      birth_date: '20092012',
    }).returning();

    const [stuNoDob] = await db.insert(students).values({
      nis: `T6N${suffix}`,
      name: `Siswa NoDob ${suffix}`,
      birth_date: null,
    }).returning();

    await db.insert(enrollments).values([
      { classroom_id: cls.id, student_id: stuA.id, attendance_number: 1 },
      { classroom_id: cls.id, student_id: stuB.id, attendance_number: 2 },
      { classroom_id: cls.id, student_id: stuNoDob.id, attendance_number: 3 },
    ]);

    // Scores for A and B (A has 1 passing, 1 pending remedial)
    await db.insert(scores).values([
      { assessment_id: asm1.id, student_id: stuA.id, raw_score: 80, final_score: 80, is_remedial: false, remedial_score: null },
      { assessment_id: asm2.id, student_id: stuA.id, raw_score: 60, final_score: 60, is_remedial: true, remedial_score: null },
      { assessment_id: asm1.id, student_id: stuB.id, raw_score: 99, final_score: 99, is_remedial: false, remedial_score: null },
    ]);

    // Two meetings: 2026-12-10 (teaching log) and 2026-12-12 (attendance exception)
    await db.insert(teachingLogs).values({
      classroom_id: cls.id,
      teacher_id: teacher.id,
      tp_id: tp1.id,
      meeting_date: '2026-12-10',
      topic_covered: 'Pengenalan Dekomposisi',
      active_assignment_note: 'Kerjakan LKPD 1 sebelum Jumat',
      created_at: Date.now(),
    });

    await db.insert(attendanceRecords).values([
      { classroom_id: cls.id, student_id: stuA.id, meeting_date: '2026-12-12', status: 'S', note: 'Demam ringan', recorded_by: teacher.id },
      { classroom_id: cls.id, student_id: stuB.id, meeting_date: '2026-12-12', status: 'A', note: 'PEER_SECRET_ATT_NOTE', recorded_by: teacher.id },
    ]);

    // Active quiz with secret access token + unsubmitted & attempted quizzes
    const [tpl] = await db.insert(quizTemplates).values({
      created_by: teacher.id,
      grade_level: 8,
      tp_id: tp1.id,
      title: `Kuis BK ${suffix}`,
      questions_json: JSON.stringify([
        { id: 'q1', type: 'mc', prompt: 'Q?', points: 100, options: [{ id: 'a', text: 'A' }, { id: 'b', text: 'B' }], correctOptionId: 'a' },
      ]),
      has_short_answer: false,
      is_shared: false,
      created_at: Date.now(),
    }).returning();

    const [activeQuiz] = await db.insert(quizAssignments).values({
      assignment_code: `Q6A${suffix}`,
      template_id: tpl.id,
      classroom_id: cls.id,
      access_token: 'SECRET_TOK_99',
      is_remedial: false,
      is_active: true,
    }).returning();

    const [doneQuiz] = await db.insert(quizAssignments).values({
      assignment_code: `Q6D${suffix}`,
      template_id: tpl.id,
      classroom_id: cls.id,
      access_token: 'SECRET_TOK_88',
      is_remedial: true,
      is_active: false,
    }).returning();

    await db.insert(quizAttempts).values({
      assignment_id: doneQuiz.id,
      student_id: stuA.id,
      answers_json: JSON.stringify({ q1: 'a' }),
      objective_score: 100,
      ai_score: 0,
      final_score: 100,
      grading_status: 'AUTO_GRADED',
      submitted_at: Date.now(),
      graded_at: Date.now(),
    });

    const lookupReq = (body: unknown) =>
      new Request('http://localhost/api/public/student-lookup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });

    // 1. 400 INVALID_INPUT (malformed DOB & empty NIS)
    const badDobFmt = await publicStudentLookup({
      locals: { runtime: { env: { TMS_DB: d1 } } },
      request: lookupReq({ nis: stuA.nis, birthDate: '99999999' }),
    } as any);
    expect(badDobFmt.status).toBe(400);
    expect(badDobFmt.headers.get('Cache-Control')).toBe('private, no-store');
    expect(((await badDobFmt.json()) as any).code).toBe('INVALID_INPUT');

    const emptyNis = await publicStudentLookup({
      locals: { runtime: { env: { TMS_DB: d1 } } },
      request: lookupReq({ nis: '   ', birthDate: '15082012' }),
    } as any);
    expect(emptyNis.status).toBe(400);
    expect(((await emptyNis.json()) as any).code).toBe('INVALID_INPUT');

    // 2. 403 DOB_NOT_CONFIGURED
    const noDobRes = await publicStudentLookup({
      locals: { runtime: { env: { TMS_DB: d1 } } },
      request: lookupReq({ nis: stuNoDob.nis, birthDate: '15082012' }),
    } as any);
    expect(noDobRes.status).toBe(403);
    expect(noDobRes.headers.get('Cache-Control')).toBe('private, no-store');
    expect(((await noDobRes.json()) as any).code).toBe('DOB_NOT_CONFIGURED');

    // 3. 401 INVALID_CREDENTIALS (unknown NIS & wrong DOB)
    const unknownRes = await publicStudentLookup({
      locals: { runtime: { env: { TMS_DB: d1 } } },
      request: lookupReq({ nis: 'UNKNOWN_999', birthDate: '15082012' }),
    } as any);
    expect(unknownRes.status).toBe(401);
    expect(((await unknownRes.json()) as any).code).toBe('INVALID_CREDENTIALS');

    const wrongDobRes = await publicStudentLookup({
      locals: { runtime: { env: { TMS_DB: d1 } } },
      request: lookupReq({ nis: stuA.nis, birthDate: '01012011' }),
    } as any);
    expect(wrongDobRes.status).toBe(401);
    expect(((await wrongDobRes.json()) as any).code).toBe('INVALID_CREDENTIALS');

    // 4. 200 Valid lookup for Student A + Zero-Leak Privacy Assertion
    const okRes = await publicStudentLookup({
      locals: { runtime: { env: { TMS_DB: d1 } } },
      request: lookupReq({ nis: stuA.nis, birthDate: '15/08/2012' }),
    } as any);
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get('Cache-Control')).toBe('private, no-store');

    const rawText = await okRes.text();
    // ZERO peer data or secrets
    expect(rawText).not.toContain(stuB.name);
    expect(rawText).not.toContain(stuB.nis);
    expect(rawText).not.toContain('PEER_SECRET_ATT_NOTE');
    expect(rawText).not.toContain('15082012');
    expect(rawText).not.toContain('birth_date');
    expect(rawText).not.toContain('birthDate');
    expect(rawText).not.toContain('SECRET_TOK_99');
    expect(rawText).not.toContain('SECRET_TOK_88');
    expect(rawText).not.toContain('accessToken');
    expect(rawText).not.toContain('access_token');
    expect(rawText).not.toContain('questionsJson');
    expect(rawText).not.toContain('correctOptionId');

    const payload = JSON.parse(rawText);
    expect(payload.student).toEqual({ nis: stuA.nis, name: stuA.name });
    expect(payload.enrollments).toHaveLength(1);

    const enr = payload.enrollments[0];
    expect(enr.classroomName).toBe(cls.name);
    expect(enr.teacherName).toBe('Guru T6');
    expect(enr.assessments).toHaveLength(2);
    expect(enr.assessments[0]).toMatchObject({ title: asm1.title, kind: 'TASK', finalScore: 80, isRemedial: false });
    expect(enr.assessments[1]).toMatchObject({ title: asm2.title, kind: 'DAILY_EXAM', finalScore: 60, isRemedial: true });
    expect(enr.tpMastery).toHaveLength(1);
    expect(enr.tpMastery[0]).toMatchObject({ tpCode: tp1.code, kktp: 75, status: 'BELUM_TUNTAS' });
    expect(enr.semesterAverage).toBe(70);
    expect(enr.pendingRemedialCount).toBe(1);
    expect(enr.attendance.summary).toEqual({ totalMeetings: 2, H: 1, S: 1, I: 0, A: 0 });
    expect(enr.attendance.exceptions).toEqual([{ meetingDate: '2026-12-12', status: 'S', note: 'Demam ringan' }]);
    expect(enr.latestLog).toMatchObject({
      meetingDate: '2026-12-10',
      tpCode: tp1.code,
      topicCovered: 'Pengenalan Dekomposisi',
      activeAssignmentNote: 'Kerjakan LKPD 1 sebelum Jumat',
    });
    expect(enr.quizzes).toHaveLength(2);
    expect(enr.quizzes.find((q: any) => q.assignmentCode === activeQuiz.assignment_code)).toMatchObject({
      submitted: false,
      isActive: true,
    });
    expect(enr.quizzes.find((q: any) => q.assignmentCode === doneQuiz.assignment_code)).toMatchObject({
      submitted: true,
      gradingStatus: 'AUTO_GRADED',
      finalScore: 100,
      isRemedial: true,
    });
  });
});
