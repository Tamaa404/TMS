import type { APIRoute } from 'astro';
import { asc, eq } from 'drizzle-orm';
import { createDb } from '../../../../../db/client';
import {
  assessments,
  classrooms,
  enrollments,
  quizAssignments,
  quizAttempts,
  quizTemplates,
  students,
} from '../../../../../db/schema';
import { requireClassroomAccess } from '../../../../../lib/guards';
import { parseQuestionsJson } from '../../../../../lib/quiz';

export const GET: APIRoute = async ({ locals, params }) => {
  const id = Number(params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return Response.json({ error: 'INVALID_ID', message: 'Invalid assignment ID' }, { status: 400 });
  }

  const db = createDb(locals.runtime.env.TMS_DB);
  const [meta] = await db
    .select({
      assignment: quizAssignments,
      templateTitle: quizTemplates.title,
      questionsJson: quizTemplates.questions_json,
      hasShortAnswer: quizTemplates.has_short_answer,
      gradeLevel: quizTemplates.grade_level,
      classroomName: classrooms.name,
      classroomSubject: classrooms.subject,
      assessmentTitle: assessments.title,
      assessmentMaxScore: assessments.max_score,
      assessmentPassingScore: assessments.passing_score,
    })
    .from(quizAssignments)
    .innerJoin(quizTemplates, eq(quizAssignments.template_id, quizTemplates.id))
    .innerJoin(classrooms, eq(quizAssignments.classroom_id, classrooms.id))
    .leftJoin(assessments, eq(quizAssignments.assessment_id, assessments.id))
    .where(eq(quizAssignments.id, id))
    .limit(1);

  if (!meta) {
    return Response.json(
      { error: 'NOT_FOUND', message: 'Quiz assignment not found' },
      { status: 404 },
    );
  }

  const denied = await requireClassroomAccess(locals, db, meta.assignment.classroom_id);
  if (denied) return denied;

  const roster = await db
    .select({
      studentId: students.id,
      nis: students.nis,
      name: students.name,
      attendanceNumber: enrollments.attendance_number,
    })
    .from(enrollments)
    .innerJoin(students, eq(enrollments.student_id, students.id))
    .where(eq(enrollments.classroom_id, meta.assignment.classroom_id))
    .orderBy(asc(enrollments.attendance_number));

  const attempts = await db
    .select()
    .from(quizAttempts)
    .where(eq(quizAttempts.assignment_id, id));

  const attemptByStudent = new Map<number, typeof quizAttempts.$inferSelect>();
  for (const att of attempts) {
    attemptByStudent.set(att.student_id, att);
  }

  let autoGradedCount = 0;
  let pendingCount = 0;
  let gradedCount = 0;
  let scoreSum = 0;
  let scoreCount = 0;

  const rows = roster.map((stu) => {
    const att = attemptByStudent.get(stu.studentId);
    if (!att) {
      return {
        studentId: stu.studentId,
        attendanceNumber: stu.attendanceNumber,
        nis: stu.nis,
        name: stu.name,
        attempt: null,
      };
    }

    if (att.grading_status === 'AUTO_GRADED') autoGradedCount++;
    else if (att.grading_status === 'PENDING_AI') pendingCount++;
    else if (att.grading_status === 'GRADED') gradedCount++;

    if (att.final_score !== null && att.final_score !== undefined) {
      scoreSum += att.final_score;
      scoreCount++;
    }

    let parsedAnswers: Record<string, unknown> = {};
    try {
      parsedAnswers = JSON.parse(att.answers_json);
    } catch {
      parsedAnswers = {};
    }

    let parsedFeedback: {
      note?: string;
      shortAnswerScores?: Record<string, number>;
    } | null = null;
    if (att.ai_feedback_json) {
      try {
        parsedFeedback = JSON.parse(att.ai_feedback_json);
      } catch {
        parsedFeedback = null;
      }
    }

    return {
      studentId: stu.studentId,
      attendanceNumber: stu.attendanceNumber,
      nis: stu.nis,
      name: stu.name,
      attempt: {
        id: att.id,
        answers: parsedAnswers,
        objectiveScore: att.objective_score,
        aiScore: att.ai_score,
        finalScore: att.final_score,
        gradingStatus: att.grading_status,
        feedback: parsedFeedback,
        submittedAt: att.submitted_at,
        gradedAt: att.graded_at,
      },
    };
  });

  const questions = parseQuestionsJson(meta.questionsJson);
  const totalAttempts = attempts.length;

  return Response.json({
    assignment: {
      id: meta.assignment.id,
      assignmentCode: meta.assignment.assignment_code,
      templateId: meta.assignment.template_id,
      templateTitle: meta.templateTitle,
      hasShortAnswer: Boolean(meta.hasShortAnswer),
      gradeLevel: meta.gradeLevel,
      classroomId: meta.assignment.classroom_id,
      classroomName: meta.classroomName,
      classroomSubject: meta.classroomSubject,
      assessmentId: meta.assignment.assessment_id,
      assessmentTitle: meta.assessmentTitle ?? null,
      maxScore: meta.assessmentMaxScore ?? 100,
      passingScore: meta.assessmentPassingScore ?? null,
      accessToken: meta.assignment.access_token,
      isRemedial: Boolean(meta.assignment.is_remedial),
      maxScoreCap: meta.assignment.max_score_cap,
      expiresAt: meta.assignment.expires_at,
      isActive: Boolean(meta.assignment.is_active),
    },
    questions,
    stats: {
      enrolledCount: roster.length,
      totalAttempts,
      autoGradedCount,
      pendingCount,
      gradedCount,
      notSubmittedCount: Math.max(0, roster.length - totalAttempts),
      averageScore: scoreCount > 0 ? Math.round((scoreSum / scoreCount) * 100) / 100 : null,
    },
    rows,
  });
};
