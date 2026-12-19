import type { APIRoute } from 'astro';
import { createDb } from '../../../db/client';
import { teachingLogs } from '../../../db/schema';
import { isValidIsoDate } from '../../../lib/date';
import { checkClassroomActive, requireClassroomAccess } from '../../../lib/guards';
import {
  getClassroomTeachingLogs,
  getParallelClassProgress,
  getTeachingLogById,
  validateTpForClassroom,
} from '../../../lib/teachingLogs';
import { isValidGradeLevel } from '../../../lib/tp';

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
  const classroomIdParam =
    url.searchParams.get('classroomId') ?? url.searchParams.get('classroom_id');

  if (classroomIdParam !== null && classroomIdParam.trim() !== '') {
    const classroomId = Number(classroomIdParam);
    if (!Number.isInteger(classroomId) || classroomId <= 0) {
      return Response.json(
        { error: 'INVALID_CLASSROOM_ID', message: 'classroomId must be a positive integer' },
        { status: 400 },
      );
    }
    const accessDenied = await requireClassroomAccess(locals, db, classroomId);
    if (accessDenied) return accessDenied;

    const logs = await getClassroomTeachingLogs(db, classroomId);
    return Response.json(logs);
  }

  const gradeLevelParam =
    url.searchParams.get('gradeLevel') ?? url.searchParams.get('grade_level');
  let gradeLevel: number | undefined;
  if (gradeLevelParam !== null && gradeLevelParam.trim() !== '') {
    const parsed = Number(gradeLevelParam);
    if (!isValidGradeLevel(parsed)) {
      return Response.json(
        { error: 'INVALID_GRADE_LEVEL', message: 'gradeLevel must be 7, 8, or 9' },
        { status: 400 },
      );
    }
    gradeLevel = parsed;
  }

  const progress = await getParallelClassProgress(db, locals.user, { gradeLevel });
  return Response.json(progress);
};

export const POST: APIRoute = async ({ locals, request }) => {
  const db = createDb(locals.runtime.env.TMS_DB);

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return Response.json(
      { error: 'INVALID_JSON', message: 'Invalid JSON body' },
      { status: 400 },
    );
  }

  const classroomId = Number(body?.classroomId ?? body?.classroom_id);
  if (!Number.isInteger(classroomId) || classroomId <= 0) {
    return Response.json(
      { error: 'INVALID_CLASSROOM_ID', message: 'classroomId must be a positive integer' },
      { status: 400 },
    );
  }

  const accessDenied = await requireClassroomAccess(locals, db, classroomId);
  if (accessDenied) return accessDenied;

  const guard = await checkClassroomActive(db, classroomId);
  if (guard.notFound) {
    return Response.json(
      { error: 'NOT_FOUND', message: 'Classroom not found' },
      { status: 404 },
    );
  }
  if (guard.archived) {
    return Response.json(
      {
        error: 'SEMESTER_ARCHIVED',
        code: 'SEMESTER_ARCHIVED',
        message: 'Cannot modify archived semester',
      },
      { status: 403 },
    );
  }

  const meetingDateRaw = body?.meetingDate ?? body?.meeting_date;
  const meetingDate = typeof meetingDateRaw === 'string' ? meetingDateRaw.trim() : '';
  if (!isValidIsoDate(meetingDate)) {
    return Response.json(
      { error: 'INVALID_DATE', message: 'meetingDate must be a valid YYYY-MM-DD calendar date' },
      { status: 400 },
    );
  }

  const topicRaw = body?.topicCovered ?? body?.topic_covered;
  const topicCovered = typeof topicRaw === 'string' ? topicRaw.trim() : '';
  if (!topicCovered) {
    return Response.json(
      { error: 'INVALID_TOPIC', message: 'topicCovered is required' },
      { status: 400 },
    );
  }

  const hasTpKey = 'tpId' in body || 'tp_id' in body;
  const tpRaw = 'tpId' in body ? body.tpId : body.tp_id;
  let tpId: number | null = null;

  if (hasTpKey && tpRaw !== null && tpRaw !== undefined && String(tpRaw).trim() !== '') {
    const parsedTpId = Number(tpRaw);
    if (!Number.isInteger(parsedTpId) || parsedTpId <= 0) {
      return Response.json(
        {
          error: 'INVALID_TP_SCOPE',
          code: 'INVALID_TP_SCOPE',
          message: 'TP does not match classroom semester and grade level',
        },
        { status: 400 },
      );
    }
    const valid = await validateTpForClassroom(db, parsedTpId, classroomId);
    if (!valid) {
      return Response.json(
        {
          error: 'INVALID_TP_SCOPE',
          code: 'INVALID_TP_SCOPE',
          message: 'TP does not match classroom semester and grade level',
        },
        { status: 400 },
      );
    }
    tpId = parsedTpId;
  }

  const noteRaw = body?.activeAssignmentNote ?? body?.active_assignment_note;
  const activeAssignmentNote =
    typeof noteRaw === 'string' && noteRaw.trim() !== '' ? noteRaw.trim() : null;

  try {
    const [created] = await db
      .insert(teachingLogs)
      .values({
        classroom_id: classroomId,
        teacher_id: locals.user!.id,
        tp_id: tpId,
        meeting_date: meetingDate,
        topic_covered: topicCovered,
        active_assignment_note: activeAssignmentNote,
        created_at: Date.now(),
      })
      .returning();

    const enriched = await getTeachingLogById(db, created.id);
    return Response.json(enriched ?? created, { status: 201 });
  } catch (e: unknown) {
    const err = e as { message?: string; cause?: { message?: string } };
    const msg = `${err?.message ?? ''} ${err?.cause?.message ?? ''}`;
    if (msg.includes('UNIQUE')) {
      return Response.json(
        { error: 'DUPLICATE_LOG', message: 'Teaching log conflict' },
        { status: 409 },
      );
    }
    if (msg.includes('FOREIGN KEY')) {
      return Response.json(
        { error: 'INVALID_REFERENCE', message: 'Referenced classroom, teacher, or TP not found' },
        { status: 400 },
      );
    }
    throw e;
  }
};
