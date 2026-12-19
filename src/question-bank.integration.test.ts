import { describe, test, expect, beforeAll, afterAll } from 'vitest';
import { getPlatformProxy } from 'wrangler';
import * as fs from 'fs';
import { createDb } from './db/client';
import {
  academicYears,
  classrooms,
  enrollments,
  questionBank,
  quizAssignments,
  quizTemplates,
  semesters,
  students,
  users,
} from './db/schema';
import { eq } from 'drizzle-orm';
import {
  GET as getBank,
  POST as createBankQuestion,
} from './pages/api/question-bank/index';
import { POST as bulkCreateBank } from './pages/api/question-bank/bulk';
import {
  GET as getBankById,
  PATCH as patchBankById,
  DELETE as deleteBankById,
} from './pages/api/question-bank/[id]';
import { POST as exportFromTemplate } from './pages/api/question-bank/from-template/[templateId]';
import { POST as useBankQuestions } from './pages/api/question-bank/use';
import { POST as createQuizTemplate } from './pages/api/quizzes/templates/index';
import { POST as publicQuizEnter } from './pages/api/public/quiz/[code]/enter';
import { POST as publicQuizSubmit } from './pages/api/public/quiz/[code]/submit';
import type { SessionUser } from './lib/auth';

function makeApiContext(options: {
  url?: string;
  method?: string;
  body?: unknown;
  params?: Record<string, string>;
  user?: SessionUser | null;
  d1: D1Database;
}) {
  const url = new URL(options.url ?? 'http://localhost/api/question-bank');
  const req = new Request(url.toString(), {
    method: options.method ?? 'GET',
    headers: options.body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  return {
    request: req,
    url,
    params: options.params ?? {},
    locals: {
      user: options.user ?? undefined,
      runtime: { env: { TMS_DB: options.d1 } },
    },
  } as any;
}

describe('Question Bank (T8A) Integration Tests (Local D1)', () => {
  let proxy: any;
  let db: ReturnType<typeof createDb>;
  let d1: D1Database;

  const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const teacherA: SessionUser = {
    id: `qb_tA_${suffix}`,
    username: `qb_teacher_a_${suffix}`,
    displayName: 'Guru A',
    role: 'TEACHER',
    isActive: true,
    mustChangePassword: false,
  };
  const teacherB: SessionUser = {
    id: `qb_tB_${suffix}`,
    username: `qb_teacher_b_${suffix}`,
    displayName: 'Guru B',
    role: 'TEACHER',
    isActive: true,
    mustChangePassword: false,
  };
  const adminUser: SessionUser = {
    id: `qb_adm_${suffix}`,
    username: `qb_admin_${suffix}`,
    displayName: 'Admin QB',
    role: 'ADMIN',
    isActive: true,
    mustChangePassword: false,
  };

  let createdPrivateId = '';
  let createdMgmpId = '';

  beforeAll(async () => {
    proxy = await getPlatformProxy();
    d1 = proxy.env.TMS_DB;
    db = createDb(d1);

    const migrationFiles = fs
      .readdirSync('src/db/migrations')
      .filter((f) => f.endsWith('.sql'))
      .sort();
    for (const file of migrationFiles) {
      const migrationSql = fs.readFileSync(`src/db/migrations/${file}`, 'utf8');
      const statements = migrationSql
        .split('--> statement-breakpoint')
        .map((s) => s.trim().replace(/\r?\n/g, ' '))
        .filter(Boolean);
      for (const stmt of statements) {
        try {
          await d1.prepare(stmt).run();
        } catch {
          // Already applied
        }
      }
    }

    const now = Date.now();
    await db.insert(users).values([
      {
        id: teacherA.id,
        username: teacherA.username,
        password_hash: 'h',
        salt: 's',
        created_at: now,
        display_name: teacherA.displayName,
        role: 'TEACHER',
        is_active: true,
        must_change_password: false,
      },
      {
        id: teacherB.id,
        username: teacherB.username,
        password_hash: 'h',
        salt: 's',
        created_at: now,
        display_name: teacherB.displayName,
        role: 'TEACHER',
        is_active: true,
        must_change_password: false,
      },
      {
        id: adminUser.id,
        username: adminUser.username,
        password_hash: 'h',
        salt: 's',
        created_at: now,
        display_name: adminUser.displayName,
        role: 'ADMIN',
        is_active: true,
        must_change_password: false,
      },
    ]);
  });

  afterAll(async () => {
    // Cleanup rows created by this test suite
    try {
      await db.delete(questionBank).where(eq(questionBank.owner_id, teacherA.id));
      await db.delete(questionBank).where(eq(questionBank.owner_id, teacherB.id));
      await db.delete(questionBank).where(eq(questionBank.owner_id, adminUser.id));
    } catch {
      // Ignore cleanup errors
    }
    if (proxy) {
      await proxy.dispose();
    }
  });

  test('question_bank table and composite indexes exist', async () => {
    const tables = await d1
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'question_bank'")
      .all();
    expect(tables.results).toHaveLength(1);

    const indexes = await d1
      .prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'question_bank'")
      .all();
    const indexNames = (indexes.results as { name: string }[]).map((i) => i.name);
    expect(indexNames).toContain('question_bank_owner_visibility_idx');
    expect(indexNames).toContain('question_bank_topic_difficulty_type_idx');
  });

  test('rejects unauthenticated requests with 401', async () => {
    const res = await getBank(makeApiContext({ d1, user: null }));
    expect(res.status).toBe(401);
  });

  test('POST /api/question-bank creates all 4 question types and rejects invalid payloads', async () => {
    // Private MC by Teacher A
    const mcRes = await createBankQuestion(
      makeApiContext({
        method: 'POST',
        user: teacherA,
        d1,
        body: {
          topic: 'Sistem Komputer',
          difficulty: 'mudah',
          grade_level: '8',
          visibility: 'private',
          question_type: 'mc',
          prompt: `Otak komputer disebut ${suffix}`,
          points: 10,
          tags: 'cpu, hardware',
          options: [
            { id: 'a', text: 'CPU' },
            { id: 'b', text: 'RAM' },
          ],
          correctOptionId: 'a',
        },
      }),
    );
    expect(mcRes.status).toBe(201);
    const mcData = await mcRes.json();
    createdPrivateId = mcData.id;
    expect(mcData.visibility).toBe('private');
    expect(mcData.usageCount).toBe(0);

    // MGMP MS by Teacher A
    const msRes = await createBankQuestion(
      makeApiContext({
        method: 'POST',
        user: teacherA,
        d1,
        body: {
          topic: 'Berpikir Komputasional',
          difficulty: 'sulit',
          grade_level: '8',
          visibility: 'mgmp',
          question_type: 'ms',
          prompt: `Pilar BK adalah ${suffix}`,
          points: 15,
          tags: 'bk, dekomposisi',
          options: [
            { id: 'a', text: 'Dekomposisi' },
            { id: 'b', text: 'Abstraksi' },
            { id: 'c', text: 'Kompilasi' },
          ],
          correctOptionIds: ['a', 'b'],
        },
      }),
    );
    expect(msRes.status).toBe(201);
    const msData = await msRes.json();
    createdMgmpId = msData.id;

    // Matching by Teacher A (MGMP)
    const matchRes = await createBankQuestion(
      makeApiContext({
        method: 'POST',
        user: teacherA,
        d1,
        body: {
          topic: 'Jaringan',
          difficulty: 'sedang',
          grade_level: '8',
          visibility: 'mgmp',
          question_type: 'matching',
          prompt: `Pasangkan perangkat jaringan ${suffix}`,
          points: 20,
          leftItems: [
            { id: 'l1', text: 'Router' },
            { id: 'l2', text: 'Switch' },
          ],
          rightItems: [
            { id: 'r1', text: 'Antar jaringan' },
            { id: 'r2', text: 'Dalam LAN' },
          ],
          correctPairs: { l1: 'r1', l2: 'r2' },
        },
      }),
    );
    expect(matchRes.status).toBe(201);

    // Short answer by Teacher A (MGMP)
    const saRes = await createBankQuestion(
      makeApiContext({
        method: 'POST',
        user: teacherA,
        d1,
        body: {
          topic: 'Algoritma',
          difficulty: 'sulit',
          grade_level: '9',
          visibility: 'mgmp',
          question_type: 'short_answer',
          prompt: `Jelaskan flowchart ${suffix}`,
          points: 25,
          rubric: 'Menjelaskan diagram alir langkah algoritma',
        },
      }),
    );
    expect(saRes.status).toBe(201);

    // Invalid payload -> 422
    const badRes = await createBankQuestion(
      makeApiContext({
        method: 'POST',
        user: teacherA,
        d1,
        body: {
          topic: 'TIK',
          question_type: 'mc',
          prompt: 'Bad MC',
          options: [{ id: 'a', text: 'Only one' }],
          correctOptionId: 'a',
        },
      }),
    );
    expect(badRes.status).toBe(422);
  });

  test('enforces visibility isolation and filters/pagination/random draw', async () => {
    // Teacher B should NOT see Teacher A's private question
    const bListRes = await getBank(
      makeApiContext({
        url: `http://localhost/api/question-bank?scope=all&q=${encodeURIComponent(suffix)}`,
        user: teacherB,
        d1,
      }),
    );
    expect(bListRes.status).toBe(200);
    const bList = await bListRes.json();
    const bIds = bList.items.map((i: any) => i.id);
    expect(bIds).not.toContain(createdPrivateId);
    expect(bIds).toContain(createdMgmpId);

    // Teacher B directly GET private question -> 403
    const bGetPrivate = await getBankById(
      makeApiContext({ params: { id: createdPrivateId }, user: teacherB, d1 }),
    );
    expect(bGetPrivate.status).toBe(403);

    // Teacher A scope=mine sees private question
    const aMineRes = await getBank(
      makeApiContext({
        url: `http://localhost/api/question-bank?scope=mine&q=${encodeURIComponent(suffix)}&page=1&limit=2`,
        user: teacherA,
        d1,
      }),
    );
    expect(aMineRes.status).toBe(200);
    const aMine = await aMineRes.json();
    expect(aMine.items).toHaveLength(2);
    expect(aMine.pagination.total).toBe(4);
    expect(aMine.pagination.totalPages).toBe(2);

    // Random draw returns at most N matching items
    const randRes = await getBank(
      makeApiContext({
        url: `http://localhost/api/question-bank?scope=all&q=${encodeURIComponent(suffix)}&random=2`,
        user: teacherA,
        d1,
      }),
    );
    expect(randRes.status).toBe(200);
    const randData = await randRes.json();
    expect(randData.items).toHaveLength(2);
    expect(randData.totalAvailable).toBe(4);

    // Filter by topic + difficulty + type
    const filteredRes = await getBank(
      makeApiContext({
        url: `http://localhost/api/question-bank?topic=Algoritma&difficulty=sulit&question_type=short_answer&q=${encodeURIComponent(suffix)}`,
        user: teacherA,
        d1,
      }),
    );
    const filteredData = await filteredRes.json();
    expect(filteredData.items).toHaveLength(1);
    expect(filteredData.items[0].questionType).toBe('short_answer');
  });

  test('enforces owner-only or admin PATCH and DELETE', async () => {
    // Teacher B cannot edit Teacher A's question
    const bPatch = await patchBankById(
      makeApiContext({
        method: 'PATCH',
        params: { id: createdPrivateId },
        user: teacherB,
        d1,
        body: { difficulty: 'sulit' },
      }),
    );
    expect(bPatch.status).toBe(403);

    // Teacher B cannot delete Teacher A's question
    const bDelete = await deleteBankById(
      makeApiContext({
        method: 'DELETE',
        params: { id: createdPrivateId },
        user: teacherB,
        d1,
      }),
    );
    expect(bDelete.status).toBe(403);

    // Teacher A can edit own metadata while preserving options/answer_key
    const aPatch = await patchBankById(
      makeApiContext({
        method: 'PATCH',
        params: { id: createdPrivateId },
        user: teacherA,
        d1,
        body: { difficulty: 'sedang', tags: 'updated-tag' },
      }),
    );
    expect(aPatch.status).toBe(200);
    const updated = await aPatch.json();
    expect(updated.difficulty).toBe('sedang');
    expect(updated.tags).toBe('updated-tag');
    expect(updated.question.options).toHaveLength(2);

    // Admin can edit Teacher A's question
    const admPatch = await patchBankById(
      makeApiContext({
        method: 'PATCH',
        params: { id: createdPrivateId },
        user: adminUser,
        d1,
        body: { difficulty: 'mudah' },
      }),
    );
    expect(admPatch.status).toBe(200);
  });

  test('POST /api/question-bank/bulk inserts >5 rows via chunking (JSON + TSV)', async () => {
    // 7 JSON rows (> D1 5-row insert chunk limit)
    const jsonBatch = Array.from({ length: 7 }, (_, idx) => ({
      topic: 'TIK',
      difficulty: idx % 2 === 0 ? 'mudah' : 'sedang',
      grade_level: '8',
      visibility: 'private',
      question_type: 'mc',
      prompt: `Bulk JSON Q${idx + 1} ${suffix}`,
      points: 10,
      options: [
        { id: 'a', text: 'Benar' },
        { id: 'b', text: 'Salah' },
      ],
      correctOptionId: 'a',
    }));

    const jsonRes = await bulkCreateBank(
      makeApiContext({
        method: 'POST',
        user: teacherB,
        d1,
        body: jsonBatch,
      }),
    );
    expect(jsonRes.status).toBe(201);
    const jsonData = await jsonRes.json();
    expect(jsonData.created).toBe(7);

    // TSV bulk paste
    const tsvText = [
      'type\ttopic\tdifficulty\tgrade_level\tpoints\tprompt\toptions\tanswer_key\ttags',
      `mc\tJaringan\tmudah\t8\t10\tTSV MC ${suffix}\tLAN|WAN\tA\ttsv`,
      `short_answer\tAlgoritma\tsedang\t8\t15\tTSV SA ${suffix}\t\tRubrik TSV\ttsv`,
    ].join('\n');

    const tsvRes = await bulkCreateBank(
      makeApiContext({
        method: 'POST',
        user: teacherB,
        d1,
        body: { format: 'tsv', tsv: tsvText },
      }),
    );
    expect(tsvRes.status).toBe(201);
    const tsvData = await tsvRes.json();
    expect(tsvData.created).toBe(2);
  });

  test('from-template export & Snapshot-on-Import keep quiz templates and public endpoints isolated', async () => {
    // Create an academic year, active semester, classroom, student, and enrollment
    const [ay] = await db
      .insert(academicYears)
      .values({ name: `2099-${suffix}`, is_active: true })
      .returning();
    const [sem] = await db
      .insert(semesters)
      .values({
        academic_year_id: ay.id,
        name: `Ganjil-${suffix}`,
        term_number: 1,
        is_active: true,
      })
      .returning();
    const [cls] = await db
      .insert(classrooms)
      .values({
        semester_id: sem.id,
        name: `8A-${suffix}`,
        subject: 'Informatika',
        teacher_id: teacherA.id,
        grade_level: 8,
      })
      .returning();
    const [stu] = await db
      .insert(students)
      .values({
        nis: `QBNIS_${suffix}`.slice(0, 20),
        name: 'Siswa Uji Bank Soal',
        birth_date: '2012-05-10',
      })
      .returning();
    await db.insert(enrollments).values({
      classroom_id: cls.id,
      student_id: stu.id,
      attendance_number: 1,
    });

    // 1. Import snapshot from bank into a new quiz template via /use
    const useRes = await useBankQuestions(
      makeApiContext({
        method: 'POST',
        user: teacherB,
        d1,
        body: { ids: [createdMgmpId] },
      }),
    );
    expect(useRes.status).toBe(200);
    const useData = await useRes.json();
    expect(useData.imported).toBe(1);
    const snapshotQ = useData.questions[0];
    expect(snapshotQ.id).not.toBe(createdMgmpId);

    // Check usage_count incremented to 1
    const [bankRowAfterUse] = await db
      .select({ usage_count: questionBank.usage_count })
      .from(questionBank)
      .where(eq(questionBank.id, createdMgmpId));
    expect(bankRowAfterUse.usage_count).toBe(1);

    // Create quiz template from the snapshot
    const tplRes = await createQuizTemplate(
      makeApiContext({
        method: 'POST',
        user: teacherB,
        d1,
        body: {
          title: `Kuis Snapshot ${suffix}`,
          gradeLevel: 8,
          isShared: false,
          questions: [snapshotQ],
        },
      }),
    );
    expect(tplRes.status).toBe(201);
    const tpl = await tplRes.json();

    // 2. Modify AND delete the source bank question — template must be completely unaffected
    const delRes = await deleteBankById(
      makeApiContext({
        method: 'DELETE',
        params: { id: createdMgmpId },
        user: teacherA,
        d1,
      }),
    );
    expect(delRes.status).toBe(200);

    // Export template back into question_bank
    const expRes = await exportFromTemplate(
      makeApiContext({
        method: 'POST',
        params: { templateId: String(tpl.id) },
        user: teacherB,
        d1,
        body: { topic: 'Berpikir Komputasional', difficulty: 'sulit', visibility: 'private' },
      }),
    );
    expect(expRes.status).toBe(201);
    const expData = await expRes.json();
    expect(expData.exported).toBe(1);

    // 3. Assign template and verify existing public /enter & /submit endpoints work untouched
    const assignCode = `QB${Date.now().toString(36).slice(-6)}`.toUpperCase();
    await db.insert(quizAssignments).values({
      assignment_code: assignCode,
      template_id: tpl.id,
      classroom_id: cls.id,
      assessment_id: null,
      access_token: 'TOKEN8',
      is_remedial: false,
      is_active: true,
    });

    const enterRes = await publicQuizEnter(
      makeApiContext({
        method: 'POST',
        params: { code: assignCode },
        d1,
        body: { nis: stu.nis, birthDate: '10052012', accessToken: 'TOKEN8' },
      }),
    );
    expect(enterRes.status).toBe(200);
    const enterData = await enterRes.json();
    expect(enterData.questions).toHaveLength(1);
    expect(enterData.questions[0].correctOptionIds).toBeUndefined();

    const submitRes = await publicQuizSubmit(
      makeApiContext({
        method: 'POST',
        params: { code: assignCode },
        d1,
        body: {
          nis: stu.nis,
          birthDate: '10052012',
          accessToken: 'TOKEN8',
          answers: { [snapshotQ.id]: snapshotQ.correctOptionIds },
        },
      }),
    );
    expect(submitRes.status).toBe(200);
    const submitData = await submitRes.json();
    expect(submitData.gradingStatus).toBe('AUTO_GRADED');
    expect(submitData.finalScore).toBe(100);
  });
});
