import type { APIRoute } from 'astro';
import { eq, inArray, asc } from 'drizzle-orm';
import { createDb } from '../../../../db/client';
import { assessments, classrooms } from '../../../../db/schema';
import { checkClassroomActive, requireClassroomAccess } from '../../../../lib/guards';

export const PATCH: APIRoute = async ({ locals, params, request }) => {
  const targetId = Number(params.id);
  if (!Number.isInteger(targetId) || targetId <= 0) {
    return Response.json({ error: 'invalid id', code: 'INVALID_ID' }, { status: 400 });
  }

  const db = createDb(locals.runtime.env.TMS_DB);

  let body: any;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: 'Invalid JSON body', code: 'INVALID_JSON' }, { status: 422 });
  }

  const rawIds = body?.assessment_ids ?? body?.ordered_ids ?? body?.ids;
  if (!Array.isArray(rawIds) || rawIds.length === 0) {
    return Response.json(
      { error: 'ordered assessment IDs array required', code: 'INVALID_IDS' },
      { status: 422 },
    );
  }

  const orderedIds = rawIds.map(Number);
  if (orderedIds.some((id) => !Number.isInteger(id) || id <= 0)) {
    return Response.json(
      { error: 'All assessment IDs must be positive integers', code: 'INVALID_IDS' },
      { status: 422 },
    );
  }

  // Find the classroom_id: targetId may be an assessment ID or directly a classroom ID
  let classroomId: number | null = null;
  const [asm] = await db
    .select({ classroomId: assessments.classroom_id })
    .from(assessments)
    .where(eq(assessments.id, targetId))
    .limit(1);

  if (asm) {
    classroomId = asm.classroomId;
  } else {
    const [cls] = await db
      .select({ id: classrooms.id })
      .from(classrooms)
      .where(eq(classrooms.id, targetId))
      .limit(1);
    if (cls) {
      classroomId = cls.id;
    }
  }

  if (!classroomId) {
    return Response.json(
      { error: 'Assessment or classroom not found', code: 'NOT_FOUND' },
      { status: 404 },
    );
  }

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

  // Verify all IDs belong to this classroom
  const existingRows = await db
    .select({ id: assessments.id })
    .from(assessments)
    .where(eq(assessments.classroom_id, classroomId));

  const existingIdSet = new Set(existingRows.map((r) => r.id));
  for (const id of orderedIds) {
    if (!existingIdSet.has(id)) {
      return Response.json(
        { error: `Assessment ID ${id} does not belong to this classroom`, code: 'INVALID_ASSESSMENT_ID' },
        { status: 422 },
      );
    }
  }

  // Update order_index sequentially: 1, 2, ..., N
  for (let i = 0; i < orderedIds.length; i++) {
    const asmId = orderedIds[i];
    const orderIndex = i + 1;
    await db
      .update(assessments)
      .set({ order_index: orderIndex })
      .where(eq(assessments.id, asmId));
  }

  const updatedRows = await db
    .select()
    .from(assessments)
    .where(eq(assessments.classroom_id, classroomId))
    .orderBy(asc(assessments.order_index));

  return Response.json(updatedRows);
};
