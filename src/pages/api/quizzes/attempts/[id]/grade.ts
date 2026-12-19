import type { APIRoute } from 'astro';
import { eq } from 'drizzle-orm';
import { createDb } from '../../../../../db/client';
import {
  assessments,
  quizAssignments,
  quizAttempts,
  quizTemplates,
} from '../../../../../db/schema';
import { checkClassroomActive, requireClassroomAccess } from '../../../../../lib/guards';
import {
  computeManualGradedScores,
  parseQuestionsJson,
  syncQuizScoreToLedger,
} from '../../../../../lib/quiz';

export const POST: APIRoute = async ({ locals, params, request }) => {
  const attemptId = Number(params.id);
  if (!Number.isInteger(attemptId) || attemptId <= 0) {
    return Response.json(
      { error: 'INVALID_ID', message: 'Invalid attempt ID' },
      { status: 400 },
    );
  }

  const db = createDb(locals.runtime.env.TMS_DB);
  const [row] = await db
    .select({
      attempt: quizAttempts,
      assignment: quizAssignments,
      questionsJson: quizTemplates.questions_json,
      assessmentMaxScore: assessments.max_score,
    })
    .from(quizAttempts)
    .innerJoin(quizAssignments, eq(quizAttempts.assignment_id, quizAssignments.id))
    .innerJoin(quizTemplates, eq(quizAssignments.template_id, quizTemplates.id))
    .leftJoin(assessments, eq(quizAssignments.assessment_id, assessments.id))
    .where(eq(quizAttempts.id, attemptId))
    .limit(1);

  if (!row) {
    return Response.json(
      { error: 'NOT_FOUND', message: 'Quiz attempt not found' },
      { status: 404 },
    );
  }

  const denied = await requireClassroomAccess(locals, db, row.assignment.classroom_id);
  if (denied) return denied;

  const activeGuard = await checkClassroomActive(db, row.assignment.classroom_id);
  if (activeGuard.archived) {
    return Response.json(
      {
        error: 'SEMESTER_ARCHIVED',
        code: 'SEMESTER_ARCHIVED',
        message: 'Cannot grade quiz attempt in an archived semester',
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
      { status: 422 },
    );
  }

  const rawScores = body?.shortAnswerScores;
  if (!rawScores || typeof rawScores !== 'object' || Array.isArray(rawScores)) {
    return Response.json(
      { error: 'INVALID_SCORES', message: 'shortAnswerScores object is required' },
      { status: 422 },
    );
  }

  const questions = parseQuestionsJson(row.questionsJson);
  let parsedAnswers: Record<string, unknown> = {};
  try {
    parsedAnswers = JSON.parse(row.attempt.answers_json);
  } catch {
    parsedAnswers = {};
  }

  const maxScore = row.assessmentMaxScore ?? 100;
  const computed = computeManualGradedScores(
    questions,
    parsedAnswers,
    rawScores as Record<string, unknown>,
    maxScore,
  );
  if (!computed.ok) {
    return Response.json(
      { error: 'INVALID_SCORES', message: computed.error },
      { status: 422 },
    );
  }

  const feedbackNote = typeof body?.feedback === 'string' ? body.feedback.trim() : '';
  const feedbackPayload = {
    note: feedbackNote || undefined,
    shortAnswerScores: Object.fromEntries(
      Object.entries(rawScores as Record<string, unknown>).map(([k, v]) => [k, Number(v)]),
    ),
    gradedBy: locals.user?.id ?? null,
    mode: 'MANUAL',
  };

  const gradedAt = Date.now();
  const [updated] = await db
    .update(quizAttempts)
    .set({
      objective_score: computed.result.objectiveScore,
      ai_score: computed.result.aiScore,
      final_score: computed.result.finalScore,
      grading_status: 'GRADED',
      ai_feedback_json: JSON.stringify(feedbackPayload),
      graded_at: gradedAt,
    })
    .where(eq(quizAttempts.id, attemptId))
    .returning();

  const syncResult = await syncQuizScoreToLedger(db, {
    assignment: {
      assessmentId: row.assignment.assessment_id,
      isRemedial: Boolean(row.assignment.is_remedial),
      maxScoreCap: row.assignment.max_score_cap,
    },
    studentId: row.attempt.student_id,
    finalScore: updated.final_score,
  });

  return Response.json({
    id: updated.id,
    objectiveScore: updated.objective_score,
    aiScore: updated.ai_score,
    finalScore: updated.final_score,
    gradingStatus: updated.grading_status,
    feedback: feedbackPayload,
    gradedAt: updated.graded_at,
    ledgerSynced: syncResult.synced,
  });
};
