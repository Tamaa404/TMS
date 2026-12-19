import type { APIRoute } from 'astro';
import { createDb } from '../../../../../db/client';
import { quizAttempts } from '../../../../../db/schema';
import {
  NO_STORE_HEADERS,
  getDrizzleErrorMessage,
  parseQuestionsJson,
  scoreQuizSubmission,
  syncQuizScoreToLedger,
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

  const answers = body?.answers;
  if (!answers || typeof answers !== 'object' || Array.isArray(answers)) {
    return Response.json(
      {
        error: 'INVALID_ANSWERS',
        code: 'INVALID_ANSWERS',
        message: 'answers must be an object keyed by question ID',
      },
      { status: 422, headers: NO_STORE_HEADERS },
    );
  }

  const db = createDb(locals.runtime.env.TMS_DB);
  const verified = await verifyPublicQuizAccess(db, code, body);
  if (!verified.ok) {
    return verified.response;
  }

  const { assignment, template, assessment, student } = verified.context;
  const questions = parseQuestionsJson(template.questions_json);
  const maxScore = assessment?.max_score ?? 100;

  const scored = scoreQuizSubmission(
    questions,
    answers as Record<string, unknown>,
    maxScore,
  );

  const submittedAt = Date.now();
  try {
    await db.insert(quizAttempts).values({
      assignment_id: assignment.id,
      student_id: student.id,
      answers_json: JSON.stringify(answers),
      objective_score: scored.objectiveScore,
      ai_score: 0,
      final_score: scored.finalScore,
      grading_status: scored.gradingStatus,
      ai_feedback_json: null,
      submitted_at: submittedAt,
      graded_at: scored.gradingStatus === 'AUTO_GRADED' ? submittedAt : null,
    });
  } catch (err) {
    const msg = getDrizzleErrorMessage(err);
    if (msg.includes('UNIQUE')) {
      return Response.json(
        {
          error: 'ALREADY_SUBMITTED',
          code: 'ALREADY_SUBMITTED',
          message: 'Jawaban Anda sudah tercatat sebelumnya',
        },
        { status: 409, headers: NO_STORE_HEADERS },
      );
    }
    throw err;
  }

  if (scored.gradingStatus === 'AUTO_GRADED' && scored.finalScore !== null) {
    await syncQuizScoreToLedger(db, {
      assignment: {
        assessmentId: assignment.assessment_id,
        isRemedial: Boolean(assignment.is_remedial),
        maxScoreCap: assignment.max_score_cap,
      },
      studentId: student.id,
      finalScore: scored.finalScore,
    });
  }

  return Response.json(
    {
      gradingStatus: scored.gradingStatus,
      finalScore: scored.finalScore,
      objectiveScore: scored.objectiveScore,
    },
    { status: 200, headers: NO_STORE_HEADERS },
  );
};
