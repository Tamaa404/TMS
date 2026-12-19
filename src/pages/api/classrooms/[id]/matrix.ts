import type { APIRoute } from 'astro';
import { createDb } from '../../../../db/client';
import {
  classrooms,
  semesters,
  academicYears,
  enrollments,
  students,
  assessments,
  assessmentCategories,
  learningObjectives,
  scores,
} from '../../../../db/schema';
import { and, eq, asc, inArray } from 'drizzle-orm';
import { requireClassroomAccess } from '../../../../lib/guards';

export const GET: APIRoute = async (context) => {
  const classroomId = Number(context.params.id);
  if (!classroomId || isNaN(classroomId)) {
    return new Response(JSON.stringify({ error: 'INVALID_ID', message: 'Invalid classroom ID' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const d1 = context.locals.runtime?.env?.TMS_DB;
  if (!d1) {
    return new Response(JSON.stringify({ error: 'DB_UNAVAILABLE', message: 'Database unavailable' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const db = createDb(d1);

  const accessDenied = await requireClassroomAccess(context.locals, db, classroomId);
  if (accessDenied) return accessDenied;

  // 1. Classroom info
  const [cls] = await db
    .select({
      id: classrooms.id,
      name: classrooms.name,
      subject: classrooms.subject,
      grade_level: classrooms.grade_level,
      semester_id: classrooms.semester_id,
      semester_name: semesters.name,
      semester_is_active: semesters.is_active,
      academic_year_name: academicYears.name,
    })
    .from(classrooms)
    .innerJoin(semesters, eq(classrooms.semester_id, semesters.id))
    .innerJoin(academicYears, eq(semesters.academic_year_id, academicYears.id))
    .where(eq(classrooms.id, classroomId))
    .limit(1);

  if (!cls) {
    return new Response(JSON.stringify({ error: 'NOT_FOUND', message: 'Classroom not found' }), {
      status: 404,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  // 2. Enrolled students
  const enrolledStudents = await db
    .select({
      id: students.id,
      nis: students.nis,
      name: students.name,
      attendance_number: enrollments.attendance_number,
    })
    .from(enrollments)
    .innerJoin(students, eq(enrollments.student_id, students.id))
    .where(eq(enrollments.classroom_id, classroomId))
    .orderBy(asc(enrollments.attendance_number));

  // 3. Assessments with TP metadata
  const classroomAssessments = await db
    .select({
      id: assessments.id,
      title: assessments.title,
      category_id: assessments.category_id,
      category_name: assessmentCategories.name,
      category_weight: assessmentCategories.weight,
      passing_score: assessments.passing_score,
      max_score: assessments.max_score,
      order_index: assessments.order_index,
      tpId: assessments.tp_id,
      kind: assessments.kind,
      tpCode: learningObjectives.code,
      tpElement: learningObjectives.element,
      tpDescription: learningObjectives.description,
      tpKktp: learningObjectives.kktp,
    })
    .from(assessments)
    .innerJoin(assessmentCategories, eq(assessments.category_id, assessmentCategories.id))
    .leftJoin(learningObjectives, eq(assessments.tp_id, learningObjectives.id))
    .where(eq(assessments.classroom_id, classroomId))
    .orderBy(asc(assessments.order_index));

  // 4. Scoped Learning Objectives (TPs) matching classroom semester and grade level
  const tps = await db
    .select({
      id: learningObjectives.id,
      semesterId: learningObjectives.semester_id,
      gradeLevel: learningObjectives.grade_level,
      code: learningObjectives.code,
      element: learningObjectives.element,
      description: learningObjectives.description,
      kktp: learningObjectives.kktp,
    })
    .from(learningObjectives)
    .where(
      and(
        eq(learningObjectives.semester_id, cls.semester_id),
        eq(learningObjectives.grade_level, cls.grade_level),
      ),
    )
    .orderBy(asc(learningObjectives.code));

  // 5. Scores
  const assessmentIds = classroomAssessments.map((a) => a.id);
  const scoreMap: Record<string, {
    id: number;
    raw_score: number | null;
    remedial_score: number | null;
    final_score: number | null;
    is_remedial: boolean;
  }> = {};

  if (assessmentIds.length > 0) {
    const scoreRows = await db
      .select()
      .from(scores)
      .where(inArray(scores.assessment_id, assessmentIds));

    for (const row of scoreRows) {
      scoreMap[`${row.student_id}_${row.assessment_id}`] = {
        id: row.id,
        raw_score: row.raw_score,
        remedial_score: row.remedial_score,
        final_score: row.final_score,
        is_remedial: Boolean(row.is_remedial),
      };
    }
  }

  return new Response(
    JSON.stringify({
      classroom: cls,
      students: enrolledStudents,
      assessments: classroomAssessments,
      scores: scoreMap,
      tps,
    }),
    {
      status: 200,
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'private, no-store',
      },
    }
  );
};
