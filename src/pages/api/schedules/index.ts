import type { APIRoute } from 'astro';
import { and, asc, eq } from 'drizzle-orm';
import { createDb } from '../../../db/client';
import { classrooms, schedules, semesters, users } from '../../../db/schema';
import { isValidTimeHHMM } from '../../../lib/date';
import { checkClassroomActive, requireClassroomAccess } from '../../../lib/guards';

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
  const teacherIdParam =
    url.searchParams.get('teacherId') ?? url.searchParams.get('teacher_id');

  let semesterId: number;
  if (semesterIdParam !== null && semesterIdParam.trim() !== '') {
    const parsed = Number(semesterIdParam);
    if (!Number.isInteger(parsed) || parsed <= 0) {
      return Response.json(
        { error: 'INVALID_SEMESTER', message: 'semesterId must be a positive integer' },
        { status: 400 },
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

  const conditions = [eq(classrooms.semester_id, semesterId)];

  if (locals.user.role !== 'ADMIN') {
    conditions.push(eq(classrooms.teacher_id, locals.user.id));
  } else if (teacherIdParam && teacherIdParam.trim() !== '') {
    conditions.push(eq(schedules.teacher_id, teacherIdParam.trim()));
  }

  const rows = await db
    .select({
      id: schedules.id,
      classroomId: schedules.classroom_id,
      teacherId: schedules.teacher_id,
      dayOfWeek: schedules.day_of_week,
      startTime: schedules.start_time,
      endTime: schedules.end_time,
      name: classrooms.name,
      gradeLevel: classrooms.grade_level,
      subject: classrooms.subject,
      semesterId: classrooms.semester_id,
      displayName: users.display_name,
      teacherUsername: users.username,
    })
    .from(schedules)
    .innerJoin(classrooms, eq(schedules.classroom_id, classrooms.id))
    .leftJoin(users, eq(schedules.teacher_id, users.id))
    .where(and(...conditions))
    .orderBy(asc(schedules.day_of_week), asc(schedules.start_time), asc(schedules.id));

  const shaped = rows.map((row) => ({
    id: row.id,
    classroomId: row.classroomId,
    teacherId: row.teacherId,
    dayOfWeek: row.dayOfWeek,
    startTime: row.startTime,
    endTime: row.endTime,
    name: row.name,
    gradeLevel: row.gradeLevel,
    subject: row.subject,
    semesterId: row.semesterId,
    displayName: row.displayName || row.teacherUsername || null,
  }));

  return Response.json(shaped);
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

  const classroomIdRaw = body?.classroomId ?? body?.classroom_id;
  const classroomId = Number(classroomIdRaw);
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

  const dayOfWeek = Number(body?.dayOfWeek ?? body?.day_of_week);
  if (!Number.isInteger(dayOfWeek) || dayOfWeek < 1 || dayOfWeek > 6) {
    return Response.json(
      { error: 'INVALID_DAY_OF_WEEK', message: 'dayOfWeek must be an integer between 1 (Mon) and 6 (Sat)' },
      { status: 400 },
    );
  }

  const startTimeRaw = body?.startTime ?? body?.start_time;
  const endTimeRaw = body?.endTime ?? body?.end_time;
  const startTime = typeof startTimeRaw === 'string' ? startTimeRaw.trim() : '';
  const endTime = typeof endTimeRaw === 'string' ? endTimeRaw.trim() : '';

  if (!isValidTimeHHMM(startTime) || !isValidTimeHHMM(endTime)) {
    return Response.json(
      { error: 'INVALID_TIME_FORMAT', message: 'startTime and endTime must use HH:MM 24-hour format' },
      { status: 400 },
    );
  }

  if (startTime >= endTime) {
    return Response.json(
      { error: 'INVALID_TIME_RANGE', message: 'startTime must be earlier than endTime' },
      { status: 400 },
    );
  }

  const [cls] = await db
    .select({
      id: classrooms.id,
      name: classrooms.name,
      gradeLevel: classrooms.grade_level,
      subject: classrooms.subject,
      semesterId: classrooms.semester_id,
      teacherId: classrooms.teacher_id,
    })
    .from(classrooms)
    .where(eq(classrooms.id, classroomId))
    .limit(1);

  if (!cls) {
    return Response.json(
      { error: 'NOT_FOUND', message: 'Classroom not found' },
      { status: 404 },
    );
  }

  const assignedTeacherId = cls.teacherId ?? locals.user!.id;

  try {
    const [created] = await db
      .insert(schedules)
      .values({
        teacher_id: assignedTeacherId,
        classroom_id: classroomId,
        day_of_week: dayOfWeek,
        start_time: startTime,
        end_time: endTime,
      })
      .returning();

    const [teacher] = await db
      .select({
        displayName: users.display_name,
        username: users.username,
      })
      .from(users)
      .where(eq(users.id, assignedTeacherId))
      .limit(1);

    return Response.json(
      {
        id: created.id,
        classroomId: created.classroom_id,
        teacherId: created.teacher_id,
        dayOfWeek: created.day_of_week,
        startTime: created.start_time,
        endTime: created.end_time,
        name: cls.name,
        gradeLevel: cls.gradeLevel,
        subject: cls.subject,
        semesterId: cls.semesterId,
        displayName: teacher?.displayName || teacher?.username || null,
      },
      { status: 201 },
    );
  } catch (e: unknown) {
    const err = e as { message?: string; cause?: { message?: string } };
    const msg = `${err?.message ?? ''} ${err?.cause?.message ?? ''}`;
    if (msg.includes('UNIQUE')) {
      return Response.json(
        { error: 'DUPLICATE_SCHEDULE', message: 'Schedule already exists' },
        { status: 409 },
      );
    }
    if (msg.includes('FOREIGN KEY')) {
      return Response.json(
        { error: 'INVALID_REFERENCE', message: 'Referenced classroom or teacher does not exist' },
        { status: 400 },
      );
    }
    throw e;
  }
};
