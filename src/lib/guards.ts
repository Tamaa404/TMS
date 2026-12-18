import { eq } from 'drizzle-orm';
import type { DB } from '../db/client';
import { classrooms, semesters, enrollments, assessments, scores } from '../db/schema';

/**
 * Ensure the current user is an active ADMIN.
 * Returns null if authorized, or a 401/403 Response otherwise.
 */
export function requireAdmin(locals: Pick<App.Locals, 'user'>): Response | null {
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
  if (locals.user.role !== 'ADMIN') {
    return Response.json(
      { error: 'FORBIDDEN', message: 'Admin privileges required' },
      { status: 403 },
    );
  }
  return null;
}

/**
 * Ensure the current user may access the given classroom (ADMIN or owning TEACHER).
 * Returns null if authorized, or a 401/403/404 Response otherwise.
 */
export async function requireClassroomAccess(
  locals: Pick<App.Locals, 'user'>,
  db: DB,
  classroomId: number,
): Promise<Response | null> {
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

  const [cls] = await db
    .select({
      id: classrooms.id,
      teacher_id: classrooms.teacher_id,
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

  if (locals.user.role === 'ADMIN') {
    return null;
  }

  if (cls.teacher_id !== locals.user.id) {
    return Response.json(
      { error: 'FORBIDDEN', message: 'You do not have access to this classroom' },
      { status: 403 },
    );
  }

  return null;
}

export async function checkClassroomActive(
  db: DB,
  classroomId: number,
): Promise<{ notFound?: boolean; archived?: boolean; semesterId?: number }> {
  const [cls] = await db
    .select({
      id: classrooms.id,
      semesterId: classrooms.semester_id,
      isActive: semesters.is_active,
    })
    .from(classrooms)
    .innerJoin(semesters, eq(classrooms.semester_id, semesters.id))
    .where(eq(classrooms.id, classroomId))
    .limit(1);

  if (!cls) {
    return { notFound: true };
  }
  if (!cls.isActive) {
    return { archived: true, semesterId: cls.semesterId };
  }
  return { semesterId: cls.semesterId };
}

export async function checkEnrollmentActive(
  db: DB,
  enrollmentId: number,
): Promise<{ notFound?: boolean; archived?: boolean; enrollment?: typeof enrollments.$inferSelect }> {
  const [enr] = await db
    .select({
      enrollment: enrollments,
      isActive: semesters.is_active,
    })
    .from(enrollments)
    .innerJoin(classrooms, eq(enrollments.classroom_id, classrooms.id))
    .innerJoin(semesters, eq(classrooms.semester_id, semesters.id))
    .where(eq(enrollments.id, enrollmentId))
    .limit(1);

  if (!enr) {
    return { notFound: true };
  }
  if (!enr.isActive) {
    return { archived: true, enrollment: enr.enrollment };
  }
  return { enrollment: enr.enrollment };
}

export async function checkAssessmentActive(
  db: DB,
  assessmentId: number,
): Promise<{ notFound?: boolean; archived?: boolean; assessment?: typeof assessments.$inferSelect }> {
  const [asm] = await db
    .select({
      assessment: assessments,
      isActive: semesters.is_active,
    })
    .from(assessments)
    .innerJoin(classrooms, eq(assessments.classroom_id, classrooms.id))
    .innerJoin(semesters, eq(classrooms.semester_id, semesters.id))
    .where(eq(assessments.id, assessmentId))
    .limit(1);

  if (!asm) {
    return { notFound: true };
  }
  if (!asm.isActive) {
    return { archived: true, assessment: asm.assessment };
  }
  return { assessment: asm.assessment };
}

export async function checkScoreActive(
  db: DB,
  scoreId: number,
): Promise<{
  notFound?: boolean;
  archived?: boolean;
  score?: typeof scores.$inferSelect;
  assessment?: typeof assessments.$inferSelect;
}> {
  const [res] = await db
    .select({
      score: scores,
      assessment: assessments,
      isActive: semesters.is_active,
    })
    .from(scores)
    .innerJoin(assessments, eq(scores.assessment_id, assessments.id))
    .innerJoin(classrooms, eq(assessments.classroom_id, classrooms.id))
    .innerJoin(semesters, eq(classrooms.semester_id, semesters.id))
    .where(eq(scores.id, scoreId))
    .limit(1);

  if (!res) {
    return { notFound: true };
  }
  if (!res.isActive) {
    return { archived: true, score: res.score, assessment: res.assessment };
  }
  return { score: res.score, assessment: res.assessment };
}
