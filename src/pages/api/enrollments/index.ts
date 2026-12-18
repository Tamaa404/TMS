import type { APIRoute } from 'astro';
import { eq, asc, and } from 'drizzle-orm';
import { createDb } from '../../../db/client';
import { enrollments, students } from '../../../db/schema';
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
      id: enrollments.id,
      classroom_id: enrollments.classroom_id,
      student_id: enrollments.student_id,
      attendance_number: enrollments.attendance_number,
      nis: students.nis,
      name: students.name,
    })
    .from(enrollments)
    .innerJoin(students, eq(enrollments.student_id, students.id))
    .where(eq(enrollments.classroom_id, classroomId))
    .orderBy(asc(enrollments.attendance_number));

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
  const studentId = Number(body?.student_id);
  const attendanceNumber = Number(body?.attendance_number);

  if (!Number.isInteger(classroomId) || classroomId <= 0) {
    return Response.json(
      { error: 'classroom_id must be a positive integer', code: 'INVALID_CLASSROOM_ID' },
      { status: 422 },
    );
  }
  if (!Number.isInteger(studentId) || studentId <= 0) {
    return Response.json(
      { error: 'student_id must be a positive integer', code: 'INVALID_STUDENT_ID' },
      { status: 422 },
    );
  }
  if (!Number.isInteger(attendanceNumber) || attendanceNumber < 1 || attendanceNumber > 99) {
    return Response.json(
      { error: 'attendance_number must be an integer between 1 and 99', code: 'INVALID_ATTENDANCE_NUMBER' },
      { status: 422 },
    );
  }

  // Verify classroom access, existence, and active semester
  const accessDenied = await requireClassroomAccess(locals, db, classroomId);
  if (accessDenied) return accessDenied;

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

  // Verify student exists
  const [stu] = await db
    .select()
    .from(students)
    .where(eq(students.id, studentId))
    .limit(1);

  if (!stu) {
    return Response.json(
      { error: 'Student not found', code: 'NOT_FOUND' },
      { status: 404 },
    );
  }

  // Check unique student in classroom
  const [existingStudentEnrollment] = await db
    .select({ id: enrollments.id })
    .from(enrollments)
    .where(
      and(
        eq(enrollments.classroom_id, classroomId),
        eq(enrollments.student_id, studentId),
      ),
    )
    .limit(1);

  if (existingStudentEnrollment) {
    return Response.json(
      { error: 'Student is already enrolled in this classroom', code: 'ALREADY_ENROLLED' },
      { status: 409 },
    );
  }

  // Check unique attendance number in classroom
  const [existingAttendance] = await db
    .select({ id: enrollments.id })
    .from(enrollments)
    .where(
      and(
        eq(enrollments.classroom_id, classroomId),
        eq(enrollments.attendance_number, attendanceNumber),
      ),
    )
    .limit(1);

  if (existingAttendance) {
    return Response.json(
      { error: 'Attendance number is already taken in this classroom', code: 'ATTENDANCE_NUMBER_TAKEN' },
      { status: 409 },
    );
  }

  try {
    const [row] = await db
      .insert(enrollments)
      .values({
        classroom_id: classroomId,
        student_id: studentId,
        attendance_number: attendanceNumber,
      })
      .returning();

    return Response.json(row, { status: 201 });
  } catch (e: any) {
    const msg = String(e?.message ?? '');
    if (msg.includes('UNIQUE')) {
      return Response.json(
        { error: 'Enrollment conflict', code: 'CONFLICT' },
        { status: 409 },
      );
    }
    throw e;
  }
};
