import type { APIRoute } from 'astro';
import { and, eq, inArray } from 'drizzle-orm';
import { createDb } from '../../../db/client';
import { scores, assessments, enrollments, students } from '../../../db/schema';
import { deriveRemedialFlags } from '../../../lib/remedial';
import { checkAssessmentActive, requireClassroomAccess } from '../../../lib/guards';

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

  // Find all assessments for this classroom
  const classroomAssessments = await db
    .select({ id: assessments.id })
    .from(assessments)
    .where(eq(assessments.classroom_id, classroomId));

  if (classroomAssessments.length === 0) {
    return Response.json({});
  }

  const assessmentIds = classroomAssessments.map((a) => a.id);
  const rows = await db
    .select()
    .from(scores)
    .where(inArray(scores.assessment_id, assessmentIds));

  // Return keyed by `${student_id}_${assessment_id}` per Requirement 8.1 & Task 11.2
  const keyedScores: Record<string, typeof rows[0]> = {};
  for (const row of rows) {
    keyedScores[`${row.student_id}_${row.assessment_id}`] = row;
  }

  return Response.json(keyedScores);
};

export const POST: APIRoute = async ({ locals, request }) => {
  const db = createDb(locals.runtime.env.TMS_DB);

  let body: any;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: 'Invalid JSON body', code: 'INVALID_JSON' }, { status: 422 });
  }

  const assessmentId = Number(body?.assessment_id);
  const studentId = Number(body?.student_id);
  const rawScore = Number(body?.raw_score);

  if (!Number.isInteger(assessmentId) || assessmentId <= 0) {
    return Response.json(
      { error: 'assessment_id must be a positive integer', code: 'INVALID_ASSESSMENT_ID' },
      { status: 422 },
    );
  }

  if (!Number.isInteger(studentId) || studentId <= 0) {
    return Response.json(
      { error: 'student_id must be a positive integer', code: 'INVALID_STUDENT_ID' },
      { status: 422 },
    );
  }

  // Active semester guard & assessment check
  const guard = await checkAssessmentActive(db, assessmentId);
  if (guard.notFound) {
    return Response.json(
      { error: 'Assessment not found', code: 'NOT_FOUND' },
      { status: 404 },
    );
  }

  const accessDenied = await requireClassroomAccess(locals, db, guard.assessment!.classroom_id);
  if (accessDenied) return accessDenied;

  if (guard.archived) {
    return Response.json(
      { error: 'Cannot modify archived semester', code: 'SEMESTER_ARCHIVED' },
      { status: 403 },
    );
  }

  const assessment = guard.assessment!;

  // Validate raw_score ∈ [0, max_score]
  if (isNaN(rawScore) || rawScore < 0 || rawScore > assessment.max_score) {
    return Response.json(
      {
        error: `raw_score must be between 0 and max_score (${assessment.max_score})`,
        code: 'INVALID_SCORE',
      },
      { status: 422 },
    );
  }

  // Check student exists
  const [stu] = await db
    .select({ id: students.id })
    .from(students)
    .where(eq(students.id, studentId))
    .limit(1);

  if (!stu) {
    return Response.json(
      { error: 'Student not found', code: 'NOT_FOUND' },
      { status: 404 },
    );
  }

  // Verify student is enrolled in this assessment's classroom
  const [enrollment] = await db
    .select({ id: enrollments.id })
    .from(enrollments)
    .where(
      and(
        eq(enrollments.classroom_id, assessment.classroom_id),
        eq(enrollments.student_id, studentId),
      ),
    )
    .limit(1);

  if (!enrollment) {
    return Response.json(
      {
        error: 'Student is not enrolled in this classroom',
        code: 'STUDENT_NOT_ENROLLED',
      },
      { status: 400 },
    );
  }

  // Derive remedial flags
  const flags = deriveRemedialFlags(rawScore, assessment.passing_score);

  // Upsert score
  const [row] = await db
    .insert(scores)
    .values({
      assessment_id: assessmentId,
      student_id: studentId,
      raw_score: rawScore,
      final_score: flags.final_score,
      is_remedial: flags.is_remedial,
      remedial_score: null,
    })
    .onConflictDoUpdate({
      target: [scores.assessment_id, scores.student_id],
      set: {
        raw_score: rawScore,
        final_score: flags.final_score,
        is_remedial: flags.is_remedial,
        remedial_score: null,
      },
    })
    .returning();

  return Response.json(
    {
      id: row.id,
      raw_score: row.raw_score,
      final_score: row.final_score,
      is_remedial: row.is_remedial,
    },
    { status: 200 },
  );
};
