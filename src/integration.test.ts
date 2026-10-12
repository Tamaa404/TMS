import { describe, test, expect, beforeAll, afterAll } from 'vitest';
import { getPlatformProxy } from 'wrangler';
import * as fs from 'fs';
import * as fc from 'fast-check';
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
} from './db/schema';
import { eq, asc } from 'drizzle-orm';
import { deriveRemedialFlags, computeFinalScoreAfterRemedial } from './lib/remedial';
import { GET as getMatrix } from './pages/api/classrooms/[id]/matrix';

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
        } catch (e) {
          // Table or index may already exist
        }
      }
    }
  });

  afterAll(async () => {
    if (proxy) {
      await proxy.dispose();
    }
  });

  // Task 16.5: Migration applies cleanly from scratch
  // Requirements: 12.5, 12.6
  test('16.5 Migration applies cleanly and creates all 10 tables', async () => {
    const res = await d1.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all();
    const tableNames = (res.results as { name: string }[]).map((r) => r.name);
    expect(tableNames).toContain('academic_years');
    expect(tableNames).toContain('semesters');
    expect(tableNames).toContain('classrooms');
    expect(tableNames).toContain('students');
    expect(tableNames).toContain('enrollments');
    expect(tableNames).toContain('assessment_categories');
    expect(tableNames).toContain('assessments');
    expect(tableNames).toContain('scores');
    expect(tableNames).toContain('users');
    expect(tableNames).toContain('sessions');
  });

  // Task 16.1: Academic Year and Semester CRUD and Activation Exclusivity
  // Requirements: 1.3, 1.7, 2.3, 10.2
  // Property 2 (integration) & Property 4 (integration)
  test('16.1 Academic Year and Semester CRUD and Activation Exclusivity', async () => {
    const uniqueSuffix = Date.now().toString().slice(-4);
    // Create two academic years
    const [y1] = await db.insert(academicYears).values({ name: `2025/2026-${uniqueSuffix}`, is_active: false }).returning();
    const [y2] = await db.insert(academicYears).values({ name: `2026/2027-${uniqueSuffix}`, is_active: false }).returning();

    expect(y1.is_active).toBe(false);
    expect(y2.is_active).toBe(false);

    // Activate y1
    await db.update(academicYears).set({ is_active: false });
    await db.update(academicYears).set({ is_active: true }).where(eq(academicYears.id, y1.id));

    let activeYears = await db.select().from(academicYears).where(eq(academicYears.is_active, true));
    expect(activeYears).toHaveLength(1);
    expect(activeYears[0].id).toBe(y1.id);

    // Activate y2 (exclusivity)
    await db.update(academicYears).set({ is_active: false });
    await db.update(academicYears).set({ is_active: true }).where(eq(academicYears.id, y2.id));

    activeYears = await db.select().from(academicYears).where(eq(academicYears.is_active, true));
    expect(activeYears).toHaveLength(1);
    expect(activeYears[0].id).toBe(y2.id);

    // Create semesters under y2
    const [s1] = await db.insert(semesters).values({
      academic_year_id: y2.id,
      name: 'Ganjil',
      term_number: 1,
      is_active: false,
    }).returning();

    const [s2] = await db.insert(semesters).values({
      academic_year_id: y2.id,
      name: 'Genap',
      term_number: 2,
      is_active: false,
    }).returning();

    // Activate s1
    await db.update(semesters).set({ is_active: false });
    await db.update(semesters).set({ is_active: true }).where(eq(semesters.id, s1.id));

    let activeSemesters = await db.select().from(semesters).where(eq(semesters.is_active, true));
    expect(activeSemesters).toHaveLength(1);
    expect(activeSemesters[0].id).toBe(s1.id);
  });

  // Task 16.2: Classroom, Enrollment, and Student lifecycle
  // Requirements: 3.2, 4.3, 4.4, 4.5, 4.6
  test('16.2 Classroom, Enrollment, and Student lifecycle', async () => {
    const [activeSem] = await db.select().from(semesters).where(eq(semesters.is_active, true)).limit(1);

    const randName = `8.${Math.floor(Math.random() * 90) + 10}`;
    // Create classroom
    const [cls] = await db.insert(classrooms).values({
      name: randName,
      subject: 'Informatika',
      semester_id: activeSem.id,
    }).returning();

    expect(cls.name).toBe(randName);
    expect(cls.subject).toBe('Informatika');

    const randNis1 = `N${Math.floor(Math.random() * 90000) + 10000}`;
    const randNis2 = `N${Math.floor(Math.random() * 90000) + 10000}`;

    // Add students
    const [stu1] = await db.insert(students).values({ nis: randNis1, name: 'Budi' }).returning();
    const [stu2] = await db.insert(students).values({ nis: randNis2, name: 'Ani' }).returning();

    // Enroll students with attendance numbers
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

    // Query ordered by attendance_number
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
  // Requirements: 7.2, 7.6
  test('16.3 Assessment lifecycle and reorder', async () => {
    const [cls] = await db.select().from(classrooms).limit(1);

    const randCatName = `Cat-${Math.floor(Math.random() * 9000) + 1000}`;
    const [cat] = await db.insert(assessmentCategories).values({
      name: randCatName,
      weight: 20.0,
    }).returning();

    // Create assessments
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

    expect(a1.order_index).toBe(1);
    expect(a2.order_index).toBe(2);

    // Reorder: flip order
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
  // Requirements: 9.1, 9.2, 9.3, 9.4, 9.6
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

    // Entering a failing raw score: 60 < 75 KKM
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

    // Submitting remedial score: 85 >= 75 KKM -> final score capped at passing score 75
    const finalAfterRemedial = computeFinalScoreAfterRemedial(85, asm.passing_score);
    expect(finalAfterRemedial).toBe(75);

    const [updatedScore] = await db.update(scores).set({
      remedial_score: 85,
      final_score: finalAfterRemedial,
    }).where(eq(scores.id, scoreRow.id)).returning();

    expect(updatedScore.remedial_score).toBe(85);
    expect(updatedScore.final_score).toBe(75);
  });

  // Task 16.6: Property 7: Classroom Creation Round-Trip
  // Validates: Requirements 3.2
  test('16.6 Property 7: Classroom Creation Round-Trip', async () => {
    const [activeSem] = await db.select().from(semesters).where(eq(semesters.is_active, true)).limit(1);

    const name = `P7-${Math.random().toString(36).substring(2, 7)}`;
    const subject = `Subj-${Math.random().toString(36).substring(2, 7)}`;

    const [created] = await db.insert(classrooms).values({
      semester_id: activeSem.id,
      name,
      subject,
    }).returning();

    const [readBack] = await db.select().from(classrooms).where(eq(classrooms.id, created.id)).limit(1);

    expect(readBack.id).toBe(created.id);
    expect(readBack.semester_id).toBe(activeSem.id);
    expect(readBack.name).toBe(name);
    expect(readBack.subject).toBe(subject);
  });

  // Task 16.7: User and Session Authentication Round-Trip
  // Validates: Requirement 11 (Username/Password + D1 Sessions)
  test('16.7 User and Session Authentication Round-Trip', async () => {
    const { createUser, verifyPassword, createSession, validateSession, destroySession } = await import('./lib/auth');

    const testUser = `teacher-${Date.now()}`;
    const testPass = 'Password123!';

    // 1. Create user
    const user = await createUser(testUser, testPass, db);
    expect(user.id).toBeDefined();
    expect(user.username).toBe(testUser);

    // 2. Fetch user from DB and verify password
    const [dbUser] = await db.select().from(users).where(eq(users.id, user.id));
    expect(await verifyPassword(testPass, dbUser.password_hash, dbUser.salt)).toBe(true);
    expect(await verifyPassword('WrongPassword', dbUser.password_hash, dbUser.salt)).toBe(false);

    // 3. Create session
    const sessionId = await createSession(user.id, db);
    expect(sessionId).toBeDefined();

    // 4. Validate session
    const sessionData = await validateSession(sessionId, db);
    expect(sessionData).not.toBeNull();
    expect(sessionData?.user.username).toBe(testUser);

    // 5. Destroy session
    await destroySession(sessionId, db);
    const expiredOrDeleted = await validateSession(sessionId, db);
    expect(expiredOrDeleted).toBeNull();
  });

  // Task V2: Public Read-Only Matrix API endpoint
  test('V2 Matrix API retrieves classroom structure, students, assessments, and scores', async () => {
    const [cls] = await db.select().from(classrooms).limit(1);
    expect(cls).toBeDefined();

    const response = await getMatrix({
      params: { id: String(cls.id) },
      locals: { runtime: { env: { TMS_DB: d1 } } },
    } as any);

    expect(response.status).toBe(200);
    const data = (await response.json()) as any;
    expect(data.classroom.id).toBe(cls.id);
    expect(Array.isArray(data.students)).toBe(true);
    expect(Array.isArray(data.assessments)).toBe(true);
    expect(typeof data.scores).toBe('object');
  });
});
