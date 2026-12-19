import type { APIRoute } from 'astro';
import { eq } from 'drizzle-orm';
import { createDb } from '../../../db/client';
import { questionBank, users } from '../../../db/schema';
import {
  serializeQuestionBankRow,
  validateQuestionBankInput,
  type QuestionBankRow,
} from '../../../lib/questionBank';

export const GET: APIRoute = async ({ locals, params }) => {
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

  const id = (params.id ?? '').trim();
  if (!id) {
    return Response.json({ error: 'INVALID_ID', message: 'Invalid question ID' }, { status: 400 });
  }

  const db = createDb(locals.runtime.env.TMS_DB);
  const [row] = await db
    .select({
      bank: questionBank,
      ownerDisplayName: users.display_name,
      ownerUsername: users.username,
    })
    .from(questionBank)
    .leftJoin(users, eq(questionBank.owner_id, users.id))
    .where(eq(questionBank.id, id))
    .limit(1);

  if (!row) {
    return Response.json(
      { error: 'NOT_FOUND', message: 'Question not found' },
      { status: 404 },
    );
  }

  const bank = row.bank;
  if (
    locals.user.role !== 'ADMIN' &&
    bank.owner_id !== locals.user.id &&
    bank.visibility !== 'mgmp'
  ) {
    return Response.json(
      { error: 'FORBIDDEN', message: 'You do not have access to this question' },
      { status: 403 },
    );
  }

  return Response.json(
    serializeQuestionBankRow(
      bank as QuestionBankRow,
      row.ownerDisplayName || row.ownerUsername || 'Unknown',
    ),
  );
};

export const PATCH: APIRoute = async ({ locals, params, request }) => {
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

  const id = (params.id ?? '').trim();
  if (!id) {
    return Response.json({ error: 'INVALID_ID', message: 'Invalid question ID' }, { status: 400 });
  }

  const db = createDb(locals.runtime.env.TMS_DB);
  const [existing] = await db
    .select({
      bank: questionBank,
      ownerDisplayName: users.display_name,
      ownerUsername: users.username,
    })
    .from(questionBank)
    .leftJoin(users, eq(questionBank.owner_id, users.id))
    .where(eq(questionBank.id, id))
    .limit(1);

  if (!existing) {
    return Response.json(
      { error: 'NOT_FOUND', message: 'Question not found' },
      { status: 404 },
    );
  }

  const row = existing.bank;
  if (locals.user.role !== 'ADMIN' && row.owner_id !== locals.user.id) {
    return Response.json(
      { error: 'FORBIDDEN', message: 'Only the question owner or Admin may edit this question' },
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

  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return Response.json(
      { error: 'INVALID_PAYLOAD', message: 'Payload must be a JSON object' },
      { status: 422 },
    );
  }

  const hasTypeOverride =
    'question_type' in body || 'questionType' in body || 'type' in body;
  const nextType = hasTypeOverride
    ? (body.question_type ?? body.questionType ?? body.type)
    : row.question_type;

  const isSameType = nextType === row.question_type;

  // Build merged candidate so partial metadata updates keep existing options/answer_key
  const merged: Record<string, unknown> = {
    id: row.id,
    visibility: 'visibility' in body ? body.visibility : row.visibility,
    grade_level:
      'gradeLevel' in body
        ? body.gradeLevel
        : 'grade_level' in body
          ? body.grade_level
          : row.grade_level ?? '8',
    topic: 'topic' in body ? body.topic : row.topic,
    difficulty: 'difficulty' in body ? body.difficulty : row.difficulty,
    question_type: nextType,
    prompt: 'prompt' in body ? body.prompt : row.prompt,
    points: 'points' in body ? body.points : row.points,
    tags: 'tags' in body ? body.tags : row.tags,
  };

  // Preserve options_json / answer_key_json when keeping same type and caller didn't send overrides
  if (isSameType) {
    const hasStructuredOptions =
      'options' in body || 'leftItems' in body || 'rightItems' in body;
    const hasRawOptions = 'options_json' in body || 'optionsJson' in body;
    if (hasStructuredOptions) {
      if ('options' in body) merged.options = body.options;
      if ('leftItems' in body) merged.leftItems = body.leftItems;
      if ('rightItems' in body) merged.rightItems = body.rightItems;
    } else if (hasRawOptions) {
      merged.options_json = 'options_json' in body ? body.options_json : body.optionsJson;
    } else {
      merged.options_json = row.options_json;
    }

    const hasStructuredAnswer =
      'correctOptionId' in body ||
      'correctOptionIds' in body ||
      'correctPairs' in body ||
      'rubric' in body;
    const hasRawAnswer = 'answer_key_json' in body || 'answerKeyJson' in body;
    if (hasStructuredAnswer) {
      if ('correctOptionId' in body) merged.correctOptionId = body.correctOptionId;
      if ('correctOptionIds' in body) merged.correctOptionIds = body.correctOptionIds;
      if ('correctPairs' in body) merged.correctPairs = body.correctPairs;
      if ('rubric' in body) merged.rubric = body.rubric;
    } else if (hasRawAnswer) {
      merged.answer_key_json = 'answer_key_json' in body ? body.answer_key_json : body.answerKeyJson;
    } else {
      merged.answer_key_json = row.answer_key_json;
    }
  } else {
    // Switching question type: copy only caller-supplied fields
    if ('options' in body) merged.options = body.options;
    if ('leftItems' in body) merged.leftItems = body.leftItems;
    if ('rightItems' in body) merged.rightItems = body.rightItems;
    if ('options_json' in body) merged.options_json = body.options_json;
    if ('optionsJson' in body) merged.optionsJson = body.optionsJson;
    if ('correctOptionId' in body) merged.correctOptionId = body.correctOptionId;
    if ('correctOptionIds' in body) merged.correctOptionIds = body.correctOptionIds;
    if ('correctPairs' in body) merged.correctPairs = body.correctPairs;
    if ('rubric' in body) merged.rubric = body.rubric;
    if ('answer_key_json' in body) merged.answer_key_json = body.answer_key_json;
    if ('answerKeyJson' in body) merged.answerKeyJson = body.answerKeyJson;
  }

  const validated = validateQuestionBankInput(merged);
  if (!validated.ok) {
    return Response.json(
      { error: 'VALIDATION_FAILED', message: validated.error },
      { status: 422 },
    );
  }

  const [updated] = await db
    .update(questionBank)
    .set({
      visibility: validated.data.visibility,
      grade_level: validated.data.grade_level,
      topic: validated.data.topic,
      difficulty: validated.data.difficulty,
      question_type: validated.data.question_type,
      prompt: validated.data.prompt,
      options_json: validated.data.options_json,
      answer_key_json: validated.data.answer_key_json,
      points: validated.data.points,
      tags: validated.data.tags,
      updated_at: Date.now(),
    })
    .where(eq(questionBank.id, id))
    .returning();

  return Response.json(
    serializeQuestionBankRow(
      updated as QuestionBankRow,
      existing.ownerDisplayName || existing.ownerUsername || 'Unknown',
    ),
  );
};

export const DELETE: APIRoute = async ({ locals, params }) => {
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

  const id = (params.id ?? '').trim();
  if (!id) {
    return Response.json({ error: 'INVALID_ID', message: 'Invalid question ID' }, { status: 400 });
  }

  const db = createDb(locals.runtime.env.TMS_DB);
  const [existing] = await db
    .select({ id: questionBank.id, owner_id: questionBank.owner_id })
    .from(questionBank)
    .where(eq(questionBank.id, id))
    .limit(1);

  if (!existing) {
    return Response.json(
      { error: 'NOT_FOUND', message: 'Question not found' },
      { status: 404 },
    );
  }

  if (locals.user.role !== 'ADMIN' && existing.owner_id !== locals.user.id) {
    return Response.json(
      { error: 'FORBIDDEN', message: 'Only the question owner or Admin may delete this question' },
      { status: 403 },
    );
  }

  await db.delete(questionBank).where(eq(questionBank.id, id));
  return Response.json({ success: true, id });
};
