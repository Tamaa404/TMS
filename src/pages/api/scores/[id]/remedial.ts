import type { APIRoute } from 'astro';
import { eq } from 'drizzle-orm';
import { createDb } from '../../../../db/client';
import { scores } from '../../../../db/schema';
import { computeFinalScoreAfterRemedial } from '../../../../lib/remedial';
import { checkScoreActive, requireClassroomAccess } from '../../../../lib/guards';

export const PATCH: APIRoute = async ({ locals, params, request }) => {
  const id = Number(params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return Response.json({ error: 'invalid id', code: 'INVALID_ID' }, { status: 400 });
  }

  const db = createDb(locals.runtime.env.TMS_DB);

  let body: any;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: 'Invalid JSON body', code: 'INVALID_JSON' }, { status: 422 });
  }

  const remedialScore = Number(body?.remedial_score);

  // Active semester guard & score existence check
  const guard = await checkScoreActive(db, id);
  if (guard.notFound) {
    return Response.json(
      { error: 'Score not found', code: 'NOT_FOUND' },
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

  const scoreRecord = guard.score!;
  const assessment = guard.assessment!;

  // Validate that is_remedial is true (Requirement 9.6)
  if (!scoreRecord.is_remedial) {
    return Response.json(
      {
        error: 'Student does not have a pending remedial status for this score',
        code: 'NOT_REMEDIAL',
      },
      { status: 422 },
    );
  }

  // Validate remedial_score range
  if (isNaN(remedialScore) || remedialScore < 0 || remedialScore > assessment.max_score) {
    return Response.json(
      {
        error: `remedial_score must be between 0 and max_score (${assessment.max_score})`,
        code: 'INVALID_SCORE',
      },
      { status: 422 },
    );
  }

  // Calculate final score using remedial engine
  const finalScore = computeFinalScoreAfterRemedial(remedialScore, assessment.passing_score);

  const [updated] = await db
    .update(scores)
    .set({
      remedial_score: remedialScore,
      final_score: finalScore,
    })
    .where(eq(scores.id, id))
    .returning();

  return Response.json({
    id: updated.id,
    final_score: updated.final_score,
    remedial_score: updated.remedial_score,
  });
};
