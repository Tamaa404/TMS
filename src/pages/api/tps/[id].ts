import type { APIRoute } from 'astro';
import { eq } from 'drizzle-orm';
import { createDb } from '../../../db/client';
import {
  assessments,
  learningObjectives,
  quizTemplates,
  semesters,
  teachingLogs,
} from '../../../db/schema';
import { requireAdmin } from '../../../lib/guards';
import { isValidGradeLevel, isValidTpElement, type TpElement } from '../../../lib/tp';

export const GET: APIRoute = async ({ locals, params }) => {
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

  const id = Number(params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return Response.json({ error: 'INVALID_ID', message: 'Invalid TP ID' }, { status: 400 });
  }

  const db = createDb(locals.runtime.env.TMS_DB);
  const [tp] = await db
    .select()
    .from(learningObjectives)
    .where(eq(learningObjectives.id, id))
    .limit(1);

  if (!tp) {
    return Response.json({ error: 'NOT_FOUND', message: 'Learning objective not found' }, { status: 404 });
  }

  return Response.json(tp);
};

export const PATCH: APIRoute = async ({ locals, params, request }) => {
  const denied = requireAdmin(locals);
  if (denied) return denied;

  const id = Number(params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return Response.json({ error: 'INVALID_ID', message: 'Invalid TP ID' }, { status: 400 });
  }

  const db = createDb(locals.runtime.env.TMS_DB);

  const [existing] = await db
    .select({
      tp: learningObjectives,
      semesterIsActive: semesters.is_active,
    })
    .from(learningObjectives)
    .innerJoin(semesters, eq(learningObjectives.semester_id, semesters.id))
    .where(eq(learningObjectives.id, id))
    .limit(1);

  if (!existing) {
    return Response.json({ error: 'NOT_FOUND', message: 'Learning objective not found' }, { status: 404 });
  }
  if (!existing.semesterIsActive) {
    return Response.json(
      {
        error: 'SEMESTER_ARCHIVED',
        code: 'SEMESTER_ARCHIVED',
        message: 'Cannot modify archived semester',
      },
      { status: 403 },
    );
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return Response.json({ error: 'Invalid JSON body' }, { status: 422 });
  }

  const updates: {
    grade_level?: number;
    code?: string;
    element?: TpElement;
    description?: string;
    kktp?: number;
  } = {};

  if ('gradeLevel' in body || 'grade_level' in body) {
    const gl = Number('gradeLevel' in body ? body.gradeLevel : body.grade_level);
    if (!isValidGradeLevel(gl)) {
      return Response.json(
        { error: 'INVALID_GRADE_LEVEL', message: 'gradeLevel must be 7, 8, or 9' },
        { status: 422 },
      );
    }
    updates.grade_level = gl;
  }

  if ('code' in body) {
    const code = String(body.code ?? '').trim();
    if (!code || code.length > 30) {
      return Response.json(
        { error: 'INVALID_CODE', message: 'code must be 1–30 characters' },
        { status: 422 },
      );
    }
    updates.code = code;
  }

  if ('element' in body) {
    if (!isValidTpElement(body.element)) {
      return Response.json(
        { error: 'INVALID_ELEMENT', message: 'element must be one of BK, TIK, SK, JKI, AD, AP, DSI, PLB' },
        { status: 422 },
      );
    }
    updates.element = body.element;
  }

  if ('description' in body) {
    const description = String(body.description ?? '').trim();
    if (!description) {
      return Response.json(
        { error: 'INVALID_DESCRIPTION', message: 'description is required' },
        { status: 422 },
      );
    }
    updates.description = description;
  }

  if ('kktp' in body) {
    const kktp = Number(body.kktp);
    if (!Number.isFinite(kktp) || kktp < 1 || kktp > 100) {
      return Response.json(
        { error: 'INVALID_KKTP', message: 'kktp must be a number between 1 and 100' },
        { status: 422 },
      );
    }
    updates.kktp = kktp;
  }

  if (Object.keys(updates).length === 0) {
    return Response.json({ error: 'No fields to update' }, { status: 422 });
  }

  try {
    const [updated] = await db
      .update(learningObjectives)
      .set(updates)
      .where(eq(learningObjectives.id, id))
      .returning();

    return Response.json(updated);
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

export const DELETE: APIRoute = async ({ locals, params }) => {
  const denied = requireAdmin(locals);
  if (denied) return denied;

  const id = Number(params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return Response.json({ error: 'INVALID_ID', message: 'Invalid TP ID' }, { status: 400 });
  }

  const db = createDb(locals.runtime.env.TMS_DB);

  const [existing] = await db
    .select({
      id: learningObjectives.id,
      semesterIsActive: semesters.is_active,
    })
    .from(learningObjectives)
    .innerJoin(semesters, eq(learningObjectives.semester_id, semesters.id))
    .where(eq(learningObjectives.id, id))
    .limit(1);

  if (!existing) {
    return Response.json({ error: 'NOT_FOUND', message: 'Learning objective not found' }, { status: 404 });
  }
  if (!existing.semesterIsActive) {
    return Response.json(
      {
        error: 'SEMESTER_ARCHIVED',
        code: 'SEMESTER_ARCHIVED',
        message: 'Cannot modify archived semester',
      },
      { status: 403 },
    );
  }

  // Referential usage check across assessments, teaching_logs, and quiz_templates
  const [usedAssessment] = await db
    .select({ id: assessments.id })
    .from(assessments)
    .where(eq(assessments.tp_id, id))
    .limit(1);
  if (usedAssessment) {
    return Response.json(
      {
        error: 'TP_IN_USE',
        code: 'TP_IN_USE',
        message: 'Learning objective is currently referenced by an assessment and cannot be deleted',
      },
      { status: 409 },
    );
  }

  const [usedLog] = await db
    .select({ id: teachingLogs.id })
    .from(teachingLogs)
    .where(eq(teachingLogs.tp_id, id))
    .limit(1);
  if (usedLog) {
    return Response.json(
      {
        error: 'TP_IN_USE',
        code: 'TP_IN_USE',
        message: 'Learning objective is currently referenced by a teaching log and cannot be deleted',
      },
      { status: 409 },
    );
  }

  const [usedQuiz] = await db
    .select({ id: quizTemplates.id })
    .from(quizTemplates)
    .where(eq(quizTemplates.tp_id, id))
    .limit(1);
  if (usedQuiz) {
    return Response.json(
      {
        error: 'TP_IN_USE',
        code: 'TP_IN_USE',
        message: 'Learning objective is currently referenced by a quiz template and cannot be deleted',
      },
      { status: 409 },
    );
  }

  await db.delete(learningObjectives).where(eq(learningObjectives.id, id));
  return Response.json({ success: true });
};
