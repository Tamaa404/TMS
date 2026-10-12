import { eq } from 'drizzle-orm';
import type { createDb } from '../db/client';
import { classrooms, semesters, enrollments, assessments, scores } from '../db/schema';

export async function checkClassroomActive(
  db: ReturnType<typeof createDb>,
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
  db: ReturnType<typeof createDb>,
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
  db: ReturnType<typeof createDb>,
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
  db: ReturnType<typeof createDb>,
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
