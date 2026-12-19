import type { APIRoute } from 'astro';
import { eq } from 'drizzle-orm';
import { createDb } from '../../../db/client';
import { teachingLogs } from '../../../db/schema';
import { isValidIsoDate } from '../../../lib/date';
import { checkClassroomActive, requireClassroomAccess } from '../../../lib/guards';
import { getTeachingLogById, validateTpForClassroom } from '../../../lib/teachingLogs';

export const PATCH: APIRoute = async ({ locals, params, request }) => {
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
    return Response.json(
      { error: 'INVALID_ID', message: 'Invalid teaching log ID' },
      { status: 400 },
    );
  }

  const db = createDb(locals.runtime.env.TMS_DB);
  const [existing] = await db
    .select()
    .from(teachingLogs)
    .where(eq(teachingLogs.id, id))
    .limit(1);

  if (!existing) {
    return Response.json(
      { error: 'NOT_FOUND', message: 'Teaching log not found' },
      { status: 404 },
    );
  }

  const accessDenied = await requireClassroomAccess(locals, db, existing.classroom_id);
  if (accessDenied) return accessDenied;

  const guard = await checkClassroomActive(db, existing.classroom_id);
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

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return Response.json(
      { error: 'INVALID_JSON', message: 'Invalid JSON body' },
      { status: 400 },
    );
  }

  const updates: {
    meeting_date?: string;
    topic_covered?: string;
    tp_id?: number | null;
    active_assignment_note?: string | null;
  } = {};

  if ('meetingDate' in body || 'meeting_date' in body) {
    const raw = 'meetingDate' in body ? body.meetingDate : body.meeting_date;
    const meetingDate = typeof raw === 'string' ? raw.trim() : '';
    if (!isValidIsoDate(meetingDate)) {
      return Response.json(
        { error: 'INVALID_DATE', message: 'meetingDate must be a valid YYYY-MM-DD calendar date' },
        { status: 400 },
      );
    }
    updates.meeting_date = meetingDate;
  }

  if ('topicCovered' in body || 'topic_covered' in body) {
    const raw = 'topicCovered' in body ? body.topicCovered : body.topic_covered;
    const topicCovered = typeof raw === 'string' ? raw.trim() : '';
    if (!topicCovered) {
      return Response.json(
        { error: 'INVALID_TOPIC', message: 'topicCovered cannot be empty' },
        { status: 400 },
      );
    }
    updates.topic_covered = topicCovered;
  }

  if ('tpId' in body || 'tp_id' in body) {
    const raw = 'tpId' in body ? body.tpId : body.tp_id;
    if (raw === null || raw === undefined || String(raw).trim() === '') {
      updates.tp_id = null;
    } else {
      const parsedTpId = Number(raw);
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
      const valid = await validateTpForClassroom(db, parsedTpId, existing.classroom_id);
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
      updates.tp_id = parsedTpId;
    }
  }

  if ('activeAssignmentNote' in body || 'active_assignment_note' in body) {
    const raw = 'activeAssignmentNote' in body ? body.activeAssignmentNote : body.active_assignment_note;
    updates.active_assignment_note =
      typeof raw === 'string' && raw.trim() !== '' ? raw.trim() : null;
  }

  if (Object.keys(updates).length === 0) {
    return Response.json(
      { error: 'NO_FIELDS', message: 'No fields to update' },
      { status: 400 },
    );
  }

  try {
    await db.update(teachingLogs).set(updates).where(eq(teachingLogs.id, id));
    const enriched = await getTeachingLogById(db, id);
    return Response.json(enriched);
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
        { error: 'INVALID_REFERENCE', message: 'Referenced TP does not exist' },
        { status: 400 },
      );
    }
    throw e;
  }
};

export const DELETE: APIRoute = async ({ locals, params }) => {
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
    return Response.json(
      { error: 'INVALID_ID', message: 'Invalid teaching log ID' },
      { status: 400 },
    );
  }

  const db = createDb(locals.runtime.env.TMS_DB);
  const [existing] = await db
    .select()
    .from(teachingLogs)
    .where(eq(teachingLogs.id, id))
    .limit(1);

  if (!existing) {
    return Response.json(
      { error: 'NOT_FOUND', message: 'Teaching log not found' },
      { status: 404 },
    );
  }

  const accessDenied = await requireClassroomAccess(locals, db, existing.classroom_id);
  if (accessDenied) return accessDenied;

  const guard = await checkClassroomActive(db, existing.classroom_id);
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

  await db.delete(teachingLogs).where(eq(teachingLogs.id, id));
  return Response.json({ success: true });
};
