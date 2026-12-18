import type { APIRoute } from 'astro';
import { eq, asc } from 'drizzle-orm';
import { createDb } from '../../../db/client';
import { assessments, assessmentCategories } from '../../../db/schema';
import { nextOrderIndex } from '../../../lib/assessments';
import { checkClassroomActive, requireClassroomAccess } from '../../../lib/guards';

export const GET: APIRoute = async ({ locals, url }) => {
  const db = createDb(locals.runtime.env.TMS_DB);
  const classroomIdParam = url.searchParams.get('classroom_id');

  if (!classroomIdParam) {
    return Response.json(
      { error: 'classroom_id is required', code: 'MISSING_CLASSROOM_ID' },
      { status: 422 },
    );
  }

  const classroomId = Number(classroomIdParam);
  if (!Number.isInteger(classroomId) || classroomId <= 0) {
    return Response.json(
      { error: 'classroom_id must be a positive integer', code: 'INVALID_CLASSROOM_ID' },
      { status: 422 },
    );
  }

  const accessDenied = await requireClassroomAccess(locals, db, classroomId);
  if (accessDenied) return accessDenied;

  const rows = await db
    .select({
      id: assessments.id,
      classroom_id: assessments.classroom_id,
      category_id: assessments.category_id,
      category_name: assessmentCategories.name,
      category_weight: assessmentCategories.weight,
      title: assessments.title,
      passing_score: assessments.passing_score,
      max_score: assessments.max_score,
      order_index: assessments.order_index,
    })
    .from(assessments)
    .innerJoin(assessmentCategories, eq(assessments.category_id, assessmentCategories.id))
    .where(eq(assessments.classroom_id, classroomId))
    .orderBy(asc(assessments.order_index));

  return Response.json(rows);
};

export const POST: APIRoute = async ({ locals, request }) => {
  const db = createDb(locals.runtime.env.TMS_DB);

  let body: any;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: 'Invalid JSON body', code: 'INVALID_JSON' }, { status: 422 });
  }

  const classroomId = Number(body?.classroom_id);
  const categoryId = Number(body?.category_id);
  const title = String(body?.title ?? '').trim();
  const maxScore = Number(body?.max_score);
  const passingScore = body?.passing_score !== undefined ? Number(body.passing_score) : 75.0;

  if (!Number.isInteger(classroomId) || classroomId <= 0) {
    return Response.json(
      { error: 'classroom_id must be a positive integer', code: 'INVALID_CLASSROOM_ID' },
      { status: 422 },
    );
  }

  if (!Number.isInteger(categoryId) || categoryId <= 0) {
    return Response.json(
      { error: 'category_id must be a positive integer', code: 'INVALID_CATEGORY_ID' },
      { status: 422 },
    );
  }

  if (!title) {
    return Response.json(
      { error: 'title is required', code: 'INVALID_TITLE' },
      { status: 422 },
    );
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

  // Check classroom access before active semester guard
  const accessDenied = await requireClassroomAccess(locals, db, classroomId);
  if (accessDenied) return accessDenied;

  // Check active semester guard
  const guard = await checkClassroomActive(db, classroomId);
  if (guard.notFound) {
    return Response.json(
      { error: 'Classroom not found', code: 'NOT_FOUND' },
      { status: 404 },
    );
  }
  if (guard.archived) {
    return Response.json(
      { error: 'Cannot modify archived semester', code: 'SEMESTER_ARCHIVED' },
      { status: 403 },
    );
  }

  // Check category exists
  const [category] = await db
    .select()
    .from(assessmentCategories)
    .where(eq(assessmentCategories.id, categoryId))
    .limit(1);

  if (!category) {
    return Response.json(
      { error: 'Assessment category not found', code: 'NOT_FOUND' },
      { status: 404 },
    );
  }

  // Auto-assign order_index
  const existingAssessments = await db
    .select({ order_index: assessments.order_index })
    .from(assessments)
    .where(eq(assessments.classroom_id, classroomId));

  const orderIndex = nextOrderIndex(existingAssessments.map((a) => a.order_index));

  try {
    const [row] = await db
      .insert(assessments)
      .values({
        classroom_id: classroomId,
        category_id: categoryId,
        title,
        max_score: maxScore,
        passing_score: passingScore,
        order_index: orderIndex,
      })
      .returning();

    return Response.json(row, { status: 201 });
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
