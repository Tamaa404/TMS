import type { APIRoute } from 'astro';
import { eq } from 'drizzle-orm';
import { createDb } from '../../../db/client';
import { assessments, assessmentCategories, scores } from '../../../db/schema';
import { checkAssessmentActive, requireClassroomAccess } from '../../../lib/guards';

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

  return Response.json(row);
};

export const PUT: APIRoute = async ({ locals, params, request }) => {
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
  const categoryId = body?.category_id !== undefined ? Number(body.category_id) : existing.category_id;
  const maxScore = body?.max_score !== undefined ? Number(body.max_score) : existing.max_score;
  const passingScore = body?.passing_score !== undefined ? Number(body.passing_score) : existing.passing_score;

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
      })
      .where(eq(assessments.id, id))
      .returning();

    return Response.json(updated);
  } catch (e: any) {
    const msg = String(e?.message ?? '');
    if (msg.includes('UNIQUE')) {
      return Response.json(
        { error: 'title must be unique within the classroom', code: 'DUPLICATE_TITLE' },
        { status: 409 },
      );
    }
    throw e;
  }
};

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

  // Clean up associated scores first to prevent orphaned records / foreign key constraint errors
  await db.delete(scores).where(eq(scores.assessment_id, id));
  await db.delete(assessments).where(eq(assessments.id, id));

  return Response.json({ success: true });
};
