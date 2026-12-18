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
  learningObjectives,
} from './db/schema';
import { eq, asc } from 'drizzle-orm';
import { deriveRemedialFlags, computeFinalScoreAfterRemedial } from './lib/remedial';
import { GET as getMatrix } from './pages/api/classrooms/[id]/matrix';
import { GET as getClassrooms } from './pages/api/classrooms/index';
import { POST as createAcademicYear } from './pages/api/academic-years/index';
import { POST as createSemester } from './pages/api/semesters/index';
import { POST as createCategory } from './pages/api/assessment-categories/index';
import { GET as getAssessments, POST as createAssessment } from './pages/api/assessments/index';
import { GET as getEnrollments } from './pages/api/enrollments/index';
import { GET as getScores } from './pages/api/scores/index';
import { POST as changePassword } from './pages/api/auth/change-password';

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
});
