import type { APIRoute } from 'astro';
import { eq } from 'drizzle-orm';
import { createDb } from '../../../db/client';
import { assessments, assessmentCategories, quizAssignments, scores } from '../../../db/schema';
import { checkAssessmentActive, requireClassroomAccess } from '../../../lib/guards';
import { validateTpForClassroom } from '../../../lib/teachingLogs';

type AssessmentKind = 'TASK' | 'DAILY_EXAM';

function isValidAssessmentKind(val: unknown): val is AssessmentKind {
  return val === 'TASK' || val === 'DAILY_EXAM';
}

export const GET: APIRoute = async ({ locals, params }) => {
  const id = Number(params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return Response.json({ error: 'invalid id', code: 'INVALID_ID' }, { status: 400 });
  }

  const db = createDb(locals.runtime.env.TMS_DB);
  const [row] = await db
    .select()
    .from(assessments)
    .where(eq(assessments.id, id))
    .limit(1);

  if (!row) {
    return Response.json({ error: 'Assessment not found', code: 'NOT_FOUND' }, { status: 404 });
  }

  const accessDenied = await requireClassroomAccess(locals, db, row.classroom_id);
  if (accessDenied) return accessDenied;

  return Response.json({ ...row, tpId: row.tp_id });
};

const updateAssessment: APIRoute = async ({ locals, params, request }) => {
  const id = Number(params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return Response.json({ error: 'invalid id', code: 'INVALID_ID' }, { status: 400 });
  }

  const db = createDb(locals.runtime.env.TMS_DB);

  let body: any;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: 'Invalid JSON body', code: 'INVALID_JSON' }, { status: 422 });
  }

  // Active semester guard & existence check
  const guard = await checkAssessmentActive(db, id);
  if (guard.notFound) {
    return Response.json({ error: 'Assessment not found', code: 'NOT_FOUND' }, { status: 404 });
  }

  const accessDenied = await requireClassroomAccess(locals, db, guard.assessment!.classroom_id);
  if (accessDenied) return accessDenied;

  if (guard.archived) {
    return Response.json(
      { error: 'Cannot modify archived semester', code: 'SEMESTER_ARCHIVED' },
      { status: 403 },
    );
  }

  const existing = guard.assessment!;
  const title = body?.title !== undefined ? String(body.title).trim() : existing.title;
  const categoryIdRaw = body?.category_id !== undefined ? body.category_id : body?.categoryId;
  const categoryId = categoryIdRaw !== undefined ? Number(categoryIdRaw) : existing.category_id;
  const maxScoreRaw = body?.max_score !== undefined ? body.max_score : body?.maxScore;
  const maxScore = maxScoreRaw !== undefined ? Number(maxScoreRaw) : existing.max_score;
  const passingScoreRaw = body?.passing_score !== undefined ? body.passing_score : body?.passingScore;
  const passingScore = passingScoreRaw !== undefined ? Number(passingScoreRaw) : existing.passing_score;

  const hasTpKey = body && ('tpId' in body || 'tp_id' in body);
  let nextTpId: number | null = existing.tp_id ?? null;
  if (hasTpKey) {
    const tpRaw = 'tpId' in body ? body.tpId : body.tp_id;
    if (tpRaw === null || tpRaw === undefined || String(tpRaw).trim() === '') {
      nextTpId = null;
    } else {
      const parsedTpId = Number(tpRaw);
      if (!Number.isInteger(parsedTpId) || parsedTpId <= 0) {
        return Response.json(
          {
            error: 'INVALID_TP_SCOPE',
            code: 'INVALID_TP_SCOPE',
            message: 'TP tidak sesuai dengan semester dan tingkat kelas ini',
          },
          { status: 400 },
        );
      }
      nextTpId = parsedTpId;
    }
  }

  let nextKind: AssessmentKind = (existing.kind as AssessmentKind) ?? 'TASK';
  if (body && 'kind' in body && body.kind !== undefined && body.kind !== null && String(body.kind).trim() !== '') {
    const candidate = String(body.kind).trim();
    if (!isValidAssessmentKind(candidate)) {
      return Response.json(
        { error: 'INVALID_KIND', code: 'INVALID_KIND', message: 'kind must be TASK or DAILY_EXAM' },
        { status: 400 },
      );
    }
    nextKind = candidate;
  }

  if (!title) {
    return Response.json({ error: 'title is required', code: 'INVALID_TITLE' }, { status: 422 });
  }

  if (isNaN(maxScore) || maxScore <= 0) {
    return Response.json(
      { error: 'max_score must be greater than 0', code: 'INVALID_MAX_SCORE' },
      { status: 422 },
    );
  }

  if (isNaN(passingScore) || passingScore < 0 || passingScore > maxScore) {
    return Response.json(
      { error: `passing_score must be between 0 and max_score (${maxScore})`, code: 'INVALID_PASSING_SCORE' },
      { status: 422 },
    );
  }

  if (nextKind === 'DAILY_EXAM' && nextTpId === null) {
    return Response.json(
      {
        error: 'DAILY_EXAM_REQUIRES_TP',
        code: 'DAILY_EXAM_REQUIRES_TP',
        message: 'Ulangan Harian wajib memilih Tujuan Pembelajaran (TP)',
      },
      { status: 400 },
    );
  }

  if (nextTpId !== null) {
    const validTp = await validateTpForClassroom(db, nextTpId, existing.classroom_id);
    if (!validTp) {
      return Response.json(
        {
          error: 'INVALID_TP_SCOPE',
          code: 'INVALID_TP_SCOPE',
          message: 'TP tidak sesuai dengan semester dan tingkat kelas ini',
        },
        { status: 400 },
      );
    }
  }

  if (categoryId !== existing.category_id) {
    const [cat] = await db
      .select()
      .from(assessmentCategories)
      .where(eq(assessmentCategories.id, categoryId))
      .limit(1);

    if (!cat) {
      return Response.json({ error: 'Assessment category not found', code: 'NOT_FOUND' }, { status: 404 });
    }
  }

  try {
    const [updated] = await db
      .update(assessments)
      .set({
        title,
        category_id: categoryId,
        max_score: maxScore,
        passing_score: passingScore,
        tp_id: nextTpId,
        kind: nextKind,
      })
      .where(eq(assessments.id, id))
      .returning();

    return Response.json({ ...updated, tpId: updated.tp_id });
  } catch (e: unknown) {
    const err = e as { message?: string; cause?: { message?: string } };
    const msg = `${err?.message ?? ''} ${err?.cause?.message ?? ''}`;
    if (msg.includes('UNIQUE')) {
      if (
        msg.includes('assessments_classroom_tp_daily_exam_uq') ||
        msg.includes('assessments.tp_id') ||
        (nextKind === 'DAILY_EXAM' && nextTpId !== null && !msg.includes('assessments.title'))
      ) {
        return Response.json(
          {
            error: 'DAILY_EXAM_ALREADY_EXISTS',
            code: 'DAILY_EXAM_ALREADY_EXISTS',
            message: 'TP ini sudah memiliki Ulangan Harian di kelas ini',
          },
          { status: 409 },
        );
      }
      return Response.json(
        {
          error: 'DUPLICATE_TITLE',
          code: 'DUPLICATE_TITLE',
          message: 'title must be unique within the classroom',
        },
        { status: 409 },
      );
    }
    throw e;
  }
};

export const PUT: APIRoute = updateAssessment;
export const PATCH: APIRoute = updateAssessment;

export const DELETE: APIRoute = async ({ locals, params }) => {
  const id = Number(params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return Response.json({ error: 'invalid id', code: 'INVALID_ID' }, { status: 400 });
  }

  const db = createDb(locals.runtime.env.TMS_DB);

  // Active semester guard & existence check
  const guard = await checkAssessmentActive(db, id);
  if (guard.notFound) {
    return Response.json({ error: 'Assessment not found', code: 'NOT_FOUND' }, { status: 404 });
  }

  const accessDenied = await requireClassroomAccess(locals, db, guard.assessment!.classroom_id);
  if (accessDenied) return accessDenied;

  if (guard.archived) {
    return Response.json(
      { error: 'Cannot modify archived semester', code: 'SEMESTER_ARCHIVED' },
      { status: 403 },
    );
  }

  // Detach linked quiz assignments and delete scores + assessment atomically
  await db.batch([
    db
      .update(quizAssignments)
      .set({ assessment_id: null })
      .where(eq(quizAssignments.assessment_id, id)),
    db.delete(scores).where(eq(scores.assessment_id, id)),
    db.delete(assessments).where(eq(assessments.id, id)),
  ]);

  return Response.json({ success: true });
};
