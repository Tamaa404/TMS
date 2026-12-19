import type { APIRoute } from 'astro';
import { eq } from 'drizzle-orm';
import { createDb } from '../../../../db/client';
import { learningObjectives, questionBank, quizTemplates } from '../../../../db/schema';
import {
  D1_QUESTION_BANK_INSERT_CHUNK,
  TP_ELEMENT_TO_TOPIC,
  chunkArray,
  quizQuestionToBankFields,
  serializeQuestionBankRow,
  validateQuestionBankInput,
  type QuestionBankRow,
} from '../../../../lib/questionBank';
import { parseQuestionsJson } from '../../../../lib/quiz';
import type { TpElement } from '../../../../lib/tp';

export const POST: APIRoute = async ({ locals, params, request }) => {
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

  const templateId = Number(params.templateId);
  if (!Number.isInteger(templateId) || templateId <= 0) {
    return Response.json(
      { error: 'INVALID_ID', message: 'Invalid template ID' },
      { status: 400 },
    );
  }

  const db = createDb(locals.runtime.env.TMS_DB);
  const [row] = await db
    .select({
      template: quizTemplates,
      tpCode: learningObjectives.code,
      tpElement: learningObjectives.element,
    })
    .from(quizTemplates)
    .leftJoin(learningObjectives, eq(quizTemplates.tp_id, learningObjectives.id))
    .where(eq(quizTemplates.id, templateId))
    .limit(1);

  if (!row) {
    return Response.json(
      { error: 'NOT_FOUND', message: 'Quiz template not found' },
      { status: 404 },
    );
  }

  const tpl = row.template;
  if (
    locals.user.role !== 'ADMIN' &&
    tpl.created_by !== locals.user.id &&
    !tpl.is_shared
  ) {
    return Response.json(
      { error: 'FORBIDDEN', message: 'You do not have access to this template' },
      { status: 403 },
    );
  }

  let body: Record<string, unknown> = {};
  try {
    const text = await request.text();
    if (text.trim()) {
      body = JSON.parse(text) as Record<string, unknown>;
    }
  } catch {
    return Response.json(
      { error: 'INVALID_JSON', message: 'Invalid JSON body' },
      { status: 422 },
    );
  }

  const questions = parseQuestionsJson(tpl.questions_json);
  if (questions.length === 0) {
    return Response.json(
      { error: 'EMPTY_TEMPLATE', message: 'Template contains no valid questions to export' },
      { status: 422 },
    );
  }

  const defaultTopic =
    row.tpElement && row.tpElement in TP_ELEMENT_TO_TOPIC
      ? TP_ELEMENT_TO_TOPIC[row.tpElement as TpElement]
      : 'Umum';
  const topic =
    typeof body.topic === 'string' && body.topic.trim()
      ? body.topic.trim()
      : defaultTopic;
  const difficulty =
    typeof body.difficulty === 'string' && body.difficulty.trim()
      ? body.difficulty.trim()
      : 'sedang';
  const visibility =
    typeof body.visibility === 'string' && body.visibility.trim()
      ? body.visibility.trim()
      : tpl.is_shared
        ? 'mgmp'
        : 'private';
  const gradeLevel =
    body.gradeLevel !== undefined && body.gradeLevel !== null && String(body.gradeLevel).trim() !== ''
      ? body.gradeLevel
      : body.grade_level !== undefined && body.grade_level !== null && String(body.grade_level).trim() !== ''
        ? body.grade_level
        : String(tpl.grade_level);
  const tags =
    typeof body.tags === 'string'
      ? body.tags.trim()
      : row.tpCode ?? '';

  const now = Date.now();
  const rowsToInsert: (typeof questionBank.$inferInsert)[] = [];

  for (let i = 0; i < questions.length; i++) {
    const fields = quizQuestionToBankFields(questions[i]);
    const validated = validateQuestionBankInput({
      ...fields,
      topic,
      difficulty,
      visibility,
      grade_level: gradeLevel,
      tags,
    });
    if (!validated.ok) {
      return Response.json(
        {
          error: 'VALIDATION_FAILED',
          message: `Question ${i + 1} failed validation: ${validated.error}`,
        },
        { status: 422 },
      );
    }
    rowsToInsert.push({
      id: crypto.randomUUID(),
      owner_id: locals.user.id,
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
      usage_count: 0,
      created_at: now,
      updated_at: now,
    });
  }

  const inserted: (typeof questionBank.$inferSelect)[] = [];
  for (const chunk of chunkArray(rowsToInsert, D1_QUESTION_BANK_INSERT_CHUNK)) {
    const part = await db.insert(questionBank).values(chunk).returning();
    inserted.push(...part);
  }

  const ownerName = locals.user.displayName || locals.user.username;
  const items = inserted.map((r) =>
    serializeQuestionBankRow(r as QuestionBankRow, ownerName),
  );

  return Response.json(
    {
      exported: inserted.length,
      templateId: tpl.id,
      templateTitle: tpl.title,
      items,
    },
    { status: 201 },
  );
};
