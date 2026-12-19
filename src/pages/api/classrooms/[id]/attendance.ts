import type { APIRoute } from 'astro';
import { and, eq, inArray } from 'drizzle-orm';
import { createDb } from '../../../../db/client';
import { attendanceRecords, enrollments } from '../../../../db/schema';
import {
  getClassroomAttendanceData,
  isValidAttendanceStatus,
  type AttendanceStatus,
} from '../../../../lib/attendance';
import { getWitaToday, isValidIsoDate } from '../../../../lib/date';
import { checkClassroomActive, requireClassroomAccess } from '../../../../lib/guards';

export const GET: APIRoute = async ({ locals, params, url }) => {
  const classroomId = Number(params.id);
  if (!Number.isInteger(classroomId) || classroomId <= 0) {
    return Response.json(
      { error: 'INVALID_CLASSROOM_ID', message: 'Invalid classroom ID' },
      { status: 400 },
    );
  }

  const db = createDb(locals.runtime.env.TMS_DB);
  const accessDenied = await requireClassroomAccess(locals, db, classroomId);
  if (accessDenied) return accessDenied;

  const dateParam = url.searchParams.get('date');
  const date = dateParam && dateParam.trim() !== '' ? dateParam.trim() : getWitaToday();

  if (!isValidIsoDate(date)) {
    return Response.json(
      { error: 'INVALID_DATE', message: 'date must be a valid YYYY-MM-DD calendar date' },
      { status: 400 },
    );
  }

  const data = await getClassroomAttendanceData(db, classroomId, date);
  if (!data) {
    return Response.json(
      { error: 'NOT_FOUND', message: 'Classroom not found' },
      { status: 404 },
    );
  }

  return Response.json(data, {
    headers: { 'Cache-Control': 'private, no-store' },
  });
};

export const PUT: APIRoute = async ({ locals, params, request }) => {
  const classroomId = Number(params.id);
  if (!Number.isInteger(classroomId) || classroomId <= 0) {
    return Response.json(
      { error: 'INVALID_CLASSROOM_ID', message: 'Invalid classroom ID' },
      { status: 400 },
    );
  }

  const db = createDb(locals.runtime.env.TMS_DB);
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

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return Response.json(
      { error: 'INVALID_JSON', message: 'Invalid JSON body' },
      { status: 400 },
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

  const records = body?.records;
  if (!Array.isArray(records)) {
    return Response.json(
      { error: 'INVALID_RECORDS', message: 'records must be an array' },
      { status: 400 },
    );
  }

  const enrolledRows = await db
    .select({ studentId: enrollments.student_id })
    .from(enrollments)
    .where(eq(enrollments.classroom_id, classroomId));
  const enrolledSet = new Set(enrolledRows.map((r) => r.studentId));

  const deduped = new Map<number, { status: AttendanceStatus; note: string | null }>();
  for (const item of records) {
    const rec = item as Record<string, unknown>;
    const studentId = Number(rec?.studentId ?? rec?.student_id);
    if (!Number.isInteger(studentId) || studentId <= 0 || !enrolledSet.has(studentId)) {
      return Response.json(
        {
          error: 'STUDENT_NOT_ENROLLED',
          message: `Student ${String(rec?.studentId ?? rec?.student_id ?? '')} is not enrolled in this classroom`,
        },
        { status: 400 },
      );
    }

    if (!isValidAttendanceStatus(rec?.status)) {
      return Response.json(
        { error: 'INVALID_STATUS', message: 'status must be one of H, S, I, A' },
        { status: 400 },
      );
    }

    const noteRaw = rec?.note;
    const note = typeof noteRaw === 'string' && noteRaw.trim() !== '' ? noteRaw.trim() : null;
    deduped.set(studentId, { status: rec.status, note });
  }

  const hadirIds: number[] = [];
  const exceptions: Array<{ studentId: number; status: 'S' | 'I' | 'A'; note: string | null }> = [];

  for (const [studentId, entry] of deduped.entries()) {
    if (entry.status === 'H') {
      hadirIds.push(studentId);
    } else {
      exceptions.push({ studentId, status: entry.status, note: entry.note });
    }
  }

  try {
    // Exception-based storage: remove rows reverted to 'H'
    if (hadirIds.length > 0) {
      await db
        .delete(attendanceRecords)
        .where(
          and(
            eq(attendanceRecords.classroom_id, classroomId),
            eq(attendanceRecords.meeting_date, meetingDate),
            inArray(attendanceRecords.student_id, hadirIds),
          ),
        );
    }

    // Upsert only S / I / A exception rows
    for (const ex of exceptions) {
      await db
        .insert(attendanceRecords)
        .values({
          classroom_id: classroomId,
          student_id: ex.studentId,
          meeting_date: meetingDate,
          status: ex.status,
          note: ex.note,
          recorded_by: locals.user!.id,
        })
        .onConflictDoUpdate({
          target: [
            attendanceRecords.classroom_id,
            attendanceRecords.student_id,
            attendanceRecords.meeting_date,
          ],
          set: {
            status: ex.status,
            note: ex.note,
            recorded_by: locals.user!.id,
          },
        });
    }
  } catch (e: unknown) {
    const err = e as { message?: string; cause?: { message?: string } };
    const msg = `${err?.message ?? ''} ${err?.cause?.message ?? ''}`;
    if (msg.includes('UNIQUE')) {
      return Response.json(
        { error: 'DUPLICATE_ATTENDANCE', message: 'Attendance record conflict' },
        { status: 409 },
      );
    }
    if (msg.includes('FOREIGN KEY')) {
      return Response.json(
        { error: 'INVALID_REFERENCE', message: 'Referenced classroom, student, or user not found' },
        { status: 400 },
      );
    }
    throw e;
  }

  return Response.json({
    success: true,
    meetingDate,
    savedExceptions: exceptions.length,
    clearedToHadir: hadirIds.length,
  });
};
