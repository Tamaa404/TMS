import type { APIRoute } from 'astro';
import { and, eq } from 'drizzle-orm';
import { createDb } from '../../../../../db/client';
import { quizAttempts } from '../../../../../db/schema';
import {
  NO_STORE_HEADERS,
  parseQuestionsJson,
  stripAnswerKeys,
  verifyPublicQuizAccess,
} from '../../../../../lib/quiz';

export const POST: APIRoute = async ({ locals, params, request }) => {
  const code = params.code ?? '';
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return Response.json(
      { error: 'INVALID_JSON', message: 'Request body must be valid JSON' },
      { status: 422, headers: NO_STORE_HEADERS },
    );
  }

  const db = createDb(locals.runtime.env.TMS_DB);
  const verified = await verifyPublicQuizAccess(db, code, body);
  if (!verified.ok) {
    return verified.response;
  }

  const { assignment, template, classroom, student } = verified.context;

  // Check if student already submitted an attempt (never leak answers)
  const [existing] = await db
    .select({
      grading_status: quizAttempts.grading_status,
      final_score: quizAttempts.final_score,
      objective_score: quizAttempts.objective_score,
      submitted_at: quizAttempts.submitted_at,
    })
    .from(quizAttempts)
    .where(
      and(
        eq(quizAttempts.assignment_id, assignment.id),
        eq(quizAttempts.student_id, student.id),
      ),
    )
    .limit(1);

  if (existing) {
    return Response.json(
      {
        alreadySubmitted: true,
        gradingStatus: existing.grading_status,
        finalScore: existing.final_score,
        objectiveScore: existing.objective_score,
        submittedAt: existing.submitted_at,
        student: { name: student.name, nis: student.nis },
        assignment: {
          code: assignment.assignment_code,
          title: template.title,
          classroomName: classroom.name,
        },
      },
      { status: 200, headers: NO_STORE_HEADERS },
    );
  }

  const questions = parseQuestionsJson(template.questions_json);
  const safeQuestions = stripAnswerKeys(
    questions,
    `${assignment.assignment_code}:${student.id}`,
  );

  return Response.json(
    {
      alreadySubmitted: false,
      assignment: {
        code: assignment.assignment_code,
        title: template.title,
        classroomName: classroom.name,
        expiresAt: assignment.expires_at,
        isRemedial: Boolean(assignment.is_remedial),
        hasShortAnswer: Boolean(template.has_short_answer),
      },
      student: {
        name: student.name,
        nis: student.nis,
      },
      questions: safeQuestions,
    },
    { status: 200, headers: NO_STORE_HEADERS },
  );
};
