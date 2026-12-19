import type { APIRoute } from 'astro';
import { and, asc, eq } from 'drizzle-orm';
import { createDb } from '../../../db/client';
import { learningObjectives, semesters } from '../../../db/schema';
import { requireAdmin } from '../../../lib/guards';
import { isValidGradeLevel, isValidTpElement, type TpElement } from '../../../lib/tp';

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

  const semesterIdParam =
    url.searchParams.get('semesterId') ?? url.searchParams.get('semester_id');
  const gradeLevelParam =
    url.searchParams.get('gradeLevel') ?? url.searchParams.get('grade_level');
  const elementParam = url.searchParams.get('element');

  let semesterId: number | null = null;
  if (semesterIdParam) {
    const parsed = Number(semesterIdParam);
    if (!Number.isInteger(parsed) || parsed <= 0) {
      return Response.json(
        { error: 'INVALID_SEMESTER', message: 'semesterId must be a positive integer' },
        { status: 422 },
      );
    }
    semesterId = parsed;
  } else {
    const [activeSem] = await db
      .select({ id: semesters.id })
      .from(semesters)
      .where(eq(semesters.is_active, true))
      .limit(1);
    if (!activeSem) {
      return Response.json([]);
    }
    semesterId = activeSem.id;
  }

  const conditions = [eq(learningObjectives.semester_id, semesterId)];

  if (gradeLevelParam) {
    const gl = Number(gradeLevelParam);
    if (!isValidGradeLevel(gl)) {
      return Response.json(
        { error: 'INVALID_GRADE_LEVEL', message: 'gradeLevel must be 7, 8, or 9' },
        { status: 422 },
      );
    }
    conditions.push(eq(learningObjectives.grade_level, gl));
  }

  if (elementParam) {
    if (!isValidTpElement(elementParam)) {
      return Response.json(
        { error: 'INVALID_ELEMENT', message: 'element must be one of BK, TIK, SK, JKI, AD, AP, DSI, PLB' },
        { status: 422 },
      );
    }
    conditions.push(eq(learningObjectives.element, elementParam));
  }

  const rows = await db
    .select()
    .from(learningObjectives)
    .where(conditions.length === 1 ? conditions[0] : and(...conditions))
    .orderBy(asc(learningObjectives.grade_level), asc(learningObjectives.code));

  return Response.json(rows);
};

export const POST: APIRoute = async ({ locals, request }) => {
  const denied = requireAdmin(locals);
  if (denied) return denied;

  const db = createDb(locals.runtime.env.TMS_DB);

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return Response.json({ error: 'Invalid JSON body' }, { status: 422 });
  }

  // Resolve target semester
  const semesterIdRaw = body?.semesterId ?? body?.semester_id;
  let semester: typeof semesters.$inferSelect | undefined;

  if (semesterIdRaw !== undefined && semesterIdRaw !== null && String(semesterIdRaw).trim() !== '') {
    const semesterId = Number(semesterIdRaw);
    if (!Number.isInteger(semesterId) || semesterId <= 0) {
      return Response.json(
        { error: 'INVALID_SEMESTER', message: 'semesterId must be a positive integer' },
        { status: 422 },
      );
    }
    const [found] = await db
      .select()
      .from(semesters)
      .where(eq(semesters.id, semesterId))
      .limit(1);
    if (!found) {
      return Response.json(
        { error: 'INVALID_SEMESTER', message: 'Semester not found' },
        { status: 422 },
      );
    }
    semester = found;
  } else {
    const [active] = await db
      .select()
      .from(semesters)
      .where(eq(semesters.is_active, true))
      .limit(1);
    if (!active) {
      return Response.json(
        { error: 'NO_ACTIVE_SEMESTER', message: 'No active semester configured' },
        { status: 422 },
      );
    }
    semester = active;
  }

  if (!semester.is_active) {
    return Response.json(
      {
        error: 'SEMESTER_ARCHIVED',
        code: 'SEMESTER_ARCHIVED',
        message: 'Cannot modify archived semester',
      },
      { status: 403 },
    );
  }

  const gradeLevel = Number(body?.gradeLevel ?? body?.grade_level);
  const code = String(body?.code ?? '').trim();
  const element = body?.element;
  const description = String(body?.description ?? '').trim();
  const kktp = body?.kktp !== undefined && body?.kktp !== null && body?.kktp !== ''
    ? Number(body.kktp)
    : 75;

  if (!isValidGradeLevel(gradeLevel)) {
    return Response.json(
      { error: 'INVALID_GRADE_LEVEL', message: 'gradeLevel must be 7, 8, or 9' },
      { status: 422 },
    );
  }
  if (!code || code.length > 30) {
    return Response.json(
      { error: 'INVALID_CODE', message: 'code must be 1–30 characters' },
      { status: 422 },
    );
  }
  if (!isValidTpElement(element)) {
    return Response.json(
      { error: 'INVALID_ELEMENT', message: 'element must be one of BK, TIK, SK, JKI, AD, AP, DSI, PLB' },
      { status: 422 },
    );
  }
  if (!description) {
    return Response.json(
      { error: 'INVALID_DESCRIPTION', message: 'description is required' },
      { status: 422 },
    );
  }
  if (!Number.isFinite(kktp) || kktp < 1 || kktp > 100) {
    return Response.json(
      { error: 'INVALID_KKTP', message: 'kktp must be a number between 1 and 100' },
      { status: 422 },
    );
  }

  try {
    const [created] = await db
      .insert(learningObjectives)
      .values({
        semester_id: semester.id,
        grade_level: gradeLevel,
        code,
        element: element as TpElement,
        description,
        kktp,
        created_by: locals.user!.id,
      })
      .returning();

    return Response.json(created, { status: 201 });
  } catch (e: unknown) {
    const err = e as { message?: string; cause?: { message?: string } };
    const msg = `${err?.message ?? ''} ${err?.cause?.message ?? ''}`;
    if (msg.includes('UNIQUE')) {
      return Response.json(
        {
          error: 'DUPLICATE_TP_CODE',
          code: 'DUPLICATE_TP_CODE',
          message: 'TP code already exists for this semester and grade level',
        },
        { status: 409 },
      );
    }
    throw e;
  }
};
