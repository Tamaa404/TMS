import type { APIRoute } from 'astro';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { createDb } from '../../../../db/client';
import {
  assessments,
  classrooms,
  enrollments,
  quizAssignments,
  quizAttempts,
  quizTemplates,
} from '../../../../db/schema';
import { checkClassroomActive, requireClassroomAccess } from '../../../../lib/guards';
import {
  generateAccessToken,
  generateAssignmentCode,
  getDrizzleErrorMessage,
} from '../../../../lib/quiz';

function parseExpiresAt(raw: unknown): { ok: true; value: number | null } | { ok: false } {
  if (raw === undefined || raw === null || String(raw).trim() === '') {
    return { ok: true, value: null };
  }
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw <= 0) return { ok: false };
    return { ok: true, value: Math.round(raw) };
  }
  const str = String(raw).trim();
  const asNum = Number(str);
  if (Number.isFinite(asNum) && asNum > 0) {
    return { ok: true, value: Math.round(asNum) };
  }
  const parsedMs = Date.parse(str);
  if (!Number.isFinite(parsedMs) || parsedMs <= 0) {
    return { ok: false };
  }
  return { ok: true, value: parsedMs };
}

export const GET: APIRoute = async ({ locals, url }) => {
  if (!locals.user) {
    return Response.json(
      { error: 'UNAUTHORIZED', message: 'Authentication required' },
      { status: 401 },
    );
  }
  if (!locals.user.isActive) {
    return Response.json(
      { error: 'FORBIDDEN', message: 'Account is inactive' },
      { status: 403 },
    );
  }

  const db = createDb(locals.runtime.env.TMS_DB);
  const conditions = [];

  const classroomIdParam =
    url.searchParams.get('classroomId') ?? url.searchParams.get('classroom_id');
  if (classroomIdParam !== null && classroomIdParam.trim() !== '') {
    const classroomId = Number(classroomIdParam);
    if (!Number.isInteger(classroomId) || classroomId <= 0) {
      return Response.json(
        { error: 'INVALID_CLASSROOM_ID', message: 'classroomId must be a positive integer' },
        { status: 422 },
      );
    }
    const denied = await requireClassroomAccess(locals, db, classroomId);
    if (denied) return denied;
    conditions.push(eq(quizAssignments.classroom_id, classroomId));
  } else if (locals.user.role !== 'ADMIN') {
    conditions.push(eq(classrooms.teacher_id, locals.user.id));
  }

  const templateIdParam =
    url.searchParams.get('templateId') ?? url.searchParams.get('template_id');
  if (templateIdParam !== null && templateIdParam.trim() !== '') {
    const templateId = Number(templateIdParam);
    if (!Number.isInteger(templateId) || templateId <= 0) {
      return Response.json(
        { error: 'INVALID_TEMPLATE_ID', message: 'templateId must be a positive integer' },
        { status: 422 },
      );
    }
    conditions.push(eq(quizAssignments.template_id, templateId));
  }

  const baseQuery = db
    .select({
      id: quizAssignments.id,
      assignmentCode: quizAssignments.assignment_code,
      templateId: quizAssignments.template_id,
      templateTitle: quizTemplates.title,
      hasShortAnswer: quizTemplates.has_short_answer,
      gradeLevel: quizTemplates.grade_level,
      classroomId: quizAssignments.classroom_id,
      classroomName: classrooms.name,
      classroomSubject: classrooms.subject,
      assessmentId: quizAssignments.assessment_id,
      assessmentTitle: assessments.title,
      accessToken: quizAssignments.access_token,
      isRemedial: quizAssignments.is_remedial,
      maxScoreCap: quizAssignments.max_score_cap,
      expiresAt: quizAssignments.expires_at,
      isActive: quizAssignments.is_active,
    })
    .from(quizAssignments)
    .innerJoin(quizTemplates, eq(quizAssignments.template_id, quizTemplates.id))
    .innerJoin(classrooms, eq(quizAssignments.classroom_id, classrooms.id))
    .leftJoin(assessments, eq(quizAssignments.assessment_id, assessments.id));

  const rows =
    conditions.length === 0
      ? await baseQuery.orderBy(desc(quizAssignments.id))
      : await baseQuery
          .where(conditions.length === 1 ? conditions[0] : and(...conditions))
          .orderBy(desc(quizAssignments.id));

  if (rows.length === 0) {
    return Response.json([]);
  }

  const assignmentIds = rows.map((r) => r.id);
  const classroomIds = Array.from(new Set(rows.map((r) => r.classroomId)));

  const attemptRows = await db
    .select({
      assignmentId: quizAttempts.assignment_id,
      gradingStatus: quizAttempts.grading_status,
    })
    .from(quizAttempts)
    .where(inArray(quizAttempts.assignment_id, assignmentIds));

  const enrollmentRows = await db
    .select({
      classroomId: enrollments.classroom_id,
    })
    .from(enrollments)
    .where(inArray(enrollments.classroom_id, classroomIds));

  const attemptStats = new Map<
    number,
    { totalAttempts: number; pendingCount: number; gradedCount: number }
  >();
  for (const a of attemptRows) {
    const cur = attemptStats.get(a.assignmentId) ?? {
      totalAttempts: 0,
      pendingCount: 0,
      gradedCount: 0,
    };
    cur.totalAttempts++;
    if (a.gradingStatus === 'PENDING_AI') cur.pendingCount++;
    else cur.gradedCount++;
    attemptStats.set(a.assignmentId, cur);
  }

  const enrolledCounts = new Map<number, number>();
  for (const e of enrollmentRows) {
    enrolledCounts.set(e.classroomId, (enrolledCounts.get(e.classroomId) ?? 0) + 1);
  }

  return Response.json(
    rows.map((row) => {
      const stats = attemptStats.get(row.id) ?? {
        totalAttempts: 0,
        pendingCount: 0,
        gradedCount: 0,
      };
      return {
        ...row,
        hasShortAnswer: Boolean(row.hasShortAnswer),
        isRemedial: Boolean(row.isRemedial),
        isActive: Boolean(row.isActive),
        totalAttempts: stats.totalAttempts,
        pendingCount: stats.pendingCount,
        gradedCount: stats.gradedCount,
        enrolledCount: enrolledCounts.get(row.classroomId) ?? 0,
      };
    }),
  );
};

export const POST: APIRoute = async ({ locals, request }) => {
  if (!locals.user) {
    return Response.json(
      { error: 'UNAUTHORIZED', message: 'Authentication required' },
      { status: 401 },
    );
  }
  if (!locals.user.isActive) {
    return Response.json(
      { error: 'FORBIDDEN', message: 'Account is inactive' },
      { status: 403 },
    );
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return Response.json(
      { error: 'INVALID_JSON', message: 'Invalid JSON body' },
      { status: 422 },
    );
  }

  const templateId = Number(body?.templateId ?? body?.template_id);
  const classroomId = Number(body?.classroomId ?? body?.classroom_id);

  if (!Number.isInteger(templateId) || templateId <= 0) {
    return Response.json(
      { error: 'INVALID_TEMPLATE_ID', message: 'templateId must be a positive integer' },
      { status: 422 },
    );
  }
  if (!Number.isInteger(classroomId) || classroomId <= 0) {
    return Response.json(
      { error: 'INVALID_CLASSROOM_ID', message: 'classroomId must be a positive integer' },
      { status: 422 },
    );
  }

  const db = createDb(locals.runtime.env.TMS_DB);

  const denied = await requireClassroomAccess(locals, db, classroomId);
  if (denied) return denied;

  const activeGuard = await checkClassroomActive(db, classroomId);
  if (activeGuard.notFound) {
    return Response.json(
      { error: 'NOT_FOUND', message: 'Classroom not found' },
      { status: 404 },
    );
  }
  if (activeGuard.archived) {
    return Response.json(
      {
        error: 'SEMESTER_ARCHIVED',
        code: 'SEMESTER_ARCHIVED',
        message: 'Cannot create quiz assignment in an archived semester',
      },
      { status: 403 },
    );
  }

  const [tpl] = await db
    .select()
    .from(quizTemplates)
    .where(eq(quizTemplates.id, templateId))
    .limit(1);

  if (!tpl) {
    return Response.json(
      { error: 'NOT_FOUND', message: 'Quiz template not found' },
      { status: 404 },
    );
  }
  if (
    locals.user.role !== 'ADMIN' &&
    tpl.created_by !== locals.user.id &&
    !tpl.is_shared
  ) {
    return Response.json(
      { error: 'FORBIDDEN', message: 'You do not have access to this quiz template' },
      { status: 403 },
    );
  }

  let assessmentId: number | null = null;
  const asmRaw = body?.assessmentId !== undefined ? body.assessmentId : body?.assessment_id;
  if (asmRaw !== undefined && asmRaw !== null && String(asmRaw).trim() !== '') {
    const parsedAsm = Number(asmRaw);
    if (!Number.isInteger(parsedAsm) || parsedAsm <= 0) {
      return Response.json(
        {
          error: 'INVALID_ASSESSMENT',
          code: 'INVALID_ASSESSMENT',
          message: 'assessmentId must be a positive integer',
        },
        { status: 400 },
      );
    }
    const [asm] = await db
      .select({ id: assessments.id, classroom_id: assessments.classroom_id })
      .from(assessments)
      .where(eq(assessments.id, parsedAsm))
      .limit(1);
    if (!asm || asm.classroom_id !== classroomId) {
      return Response.json(
        {
          error: 'INVALID_ASSESSMENT',
          code: 'INVALID_ASSESSMENT',
          message: 'Selected assessment does not belong to this classroom',
        },
        { status: 400 },
      );
    }
    assessmentId = asm.id;
  }

  const tokenRaw = body?.accessToken !== undefined ? body.accessToken : body?.access_token;
  let accessToken: string;
  if (tokenRaw === undefined || tokenRaw === null || String(tokenRaw).trim() === '') {
    accessToken = generateAccessToken(6);
  } else {
    accessToken = String(tokenRaw).trim().toUpperCase();
    if (!/^[A-Z0-9-]{4,20}$/.test(accessToken)) {
      return Response.json(
        {
          error: 'INVALID_TOKEN',
          message: 'accessToken must be 4–20 alphanumeric characters (or hyphens)',
        },
        { status: 422 },
      );
    }
  }

  const isRemedialRaw = body?.isRemedial !== undefined ? body.isRemedial : body?.is_remedial;
  const isRemedial = Boolean(isRemedialRaw);

  let maxScoreCap: number | null = null;
  const capRaw = body?.maxScoreCap !== undefined ? body.maxScoreCap : body?.max_score_cap;
  if (isRemedial && capRaw !== undefined && capRaw !== null && String(capRaw).trim() !== '') {
    const parsedCap = Number(capRaw);
    if (!Number.isFinite(parsedCap) || parsedCap <= 0) {
      return Response.json(
        { error: 'INVALID_MAX_SCORE_CAP', message: 'maxScoreCap must be a positive number' },
        { status: 422 },
      );
    }
    maxScoreCap = parsedCap;
  }

  const expiresParsed = parseExpiresAt(
    body?.expiresAt !== undefined ? body.expiresAt : body?.expires_at,
  );
  if (!expiresParsed.ok) {
    return Response.json(
      { error: 'INVALID_EXPIRES_AT', message: 'expiresAt must be a valid timestamp or date' },
      { status: 422 },
    );
  }

  const isActiveRaw = body?.isActive !== undefined ? body.isActive : body?.is_active;
  const isActive = isActiveRaw === undefined ? true : Boolean(isActiveRaw);

  let created: typeof quizAssignments.$inferSelect | null = null;
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = generateAssignmentCode(8);
    try {
      const [row] = await db
        .insert(quizAssignments)
        .values({
          assignment_code: code,
          template_id: templateId,
          classroom_id: classroomId,
          assessment_id: assessmentId,
          access_token: accessToken,
          is_remedial: isRemedial,
          max_score_cap: maxScoreCap,
          expires_at: expiresParsed.value,
          is_active: isActive,
        })
        .returning();
      created = row;
      break;
    } catch (err) {
      const msg = getDrizzleErrorMessage(err);
      if (msg.includes('UNIQUE') && attempt < 4) {
        continue;
      }
      throw err;
    }
  }

  if (!created) {
    return Response.json(
      { error: 'CODE_GENERATION_FAILED', message: 'Could not generate unique assignment code' },
      { status: 500 },
    );
  }

  return Response.json(
    {
      id: created.id,
      assignmentCode: created.assignment_code,
      templateId: created.template_id,
      classroomId: created.classroom_id,
      assessmentId: created.assessment_id,
      accessToken: created.access_token,
      isRemedial: Boolean(created.is_remedial),
      maxScoreCap: created.max_score_cap,
      expiresAt: created.expires_at,
      isActive: Boolean(created.is_active),
    },
    { status: 201 },
  );
};
