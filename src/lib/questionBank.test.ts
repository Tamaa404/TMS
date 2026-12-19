import { describe, expect, test } from 'vitest';
import {
  bankRowToQuizQuestion,
  parseQuestionBankTsv,
  quizQuestionToBankFields,
  validateQuestionBankInput,
  type QuestionBankRow,
} from './questionBank';
import { scoreQuizSubmission, type QuizQuestion } from './quiz';

describe('Question Bank Domain Helpers', () => {
  test('validates all 4 question types with structured payloads', () => {
    const mc = validateQuestionBankInput({
      topic: 'Sistem Komputer',
      difficulty: 'mudah',
      grade_level: 8,
      visibility: 'mgmp',
      question_type: 'mc',
      prompt: 'Apa kepanjangan CPU?',
      points: 10,
      tags: 'hardware, cpu',
      options: [
        { id: 'a', text: 'Central Processing Unit' },
        { id: 'b', text: 'Control Personal Unit' },
      ],
      correctOptionId: 'a',
    });
    expect(mc.ok).toBe(true);

    const ms = validateQuestionBankInput({
      topic: 'Sistem Komputer',
      difficulty: 'sedang',
      grade_level: '8',
      visibility: 'private',
      question_type: 'ms',
      prompt: 'Pilih perangkat input:',
      points: 15,
      options: [
        { id: 'a', text: 'Keyboard' },
        { id: 'b', text: 'Mouse' },
        { id: 'c', text: 'Monitor' },
      ],
      correctOptionIds: ['a', 'b'],
    });
    expect(ms.ok).toBe(true);

    const matching = validateQuestionBankInput({
      topic: 'Jaringan',
      difficulty: 'sulit',
      grade_level: '9',
      visibility: 'mgmp',
      question_type: 'matching',
      prompt: 'Pasangkan protokol dengan fungsinya:',
      points: 20,
      leftItems: [
        { id: 'l1', text: 'HTTP' },
        { id: 'l2', text: 'DNS' },
      ],
      rightItems: [
        { id: 'r1', text: 'Web' },
        { id: 'r2', text: 'Resolusi nama domain' },
        { id: 'r3', text: 'Transfer email' },
      ],
      correctPairs: { l1: 'r1', l2: 'r2' },
    });
    expect(matching.ok).toBe(true);

    const shortAns = validateQuestionBankInput({
      topic: 'Algoritma',
      difficulty: 'sedang',
      grade_level: '7',
      visibility: 'private',
      question_type: 'short_answer',
      prompt: 'Jelaskan pengertian algoritma.',
      points: 25,
      rubric: 'Harus menyebutkan langkah-langkah logis dan sistematis.',
    });
    expect(shortAns.ok).toBe(true);
  });

  test('validates raw options_json and answer_key_json payloads', () => {
    const res = validateQuestionBankInput({
      topic: 'TIK',
      difficulty: 'mudah',
      grade_level: '8',
      visibility: 'private',
      question_type: 'mc',
      prompt: 'Aplikasi pengolah angka adalah...',
      points: 10,
      options_json: JSON.stringify([
        { id: 'a', text: 'Spreadsheet' },
        { id: 'b', text: 'Browser' },
      ]),
      answer_key_json: JSON.stringify({ correctOptionId: 'a' }),
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data.options_json).toContain('Spreadsheet');
      expect(JSON.parse(res.data.answer_key_json)).toEqual({ correctOptionId: 'a' });
    }
  });

  test('rejects invalid question bank payloads', () => {
    expect(
      validateQuestionBankInput({
        topic: '',
        question_type: 'short_answer',
        prompt: 'P?',
      }).ok,
    ).toBe(false);

    expect(
      validateQuestionBankInput({
        topic: 'TIK',
        difficulty: 'ekstrem',
        question_type: 'short_answer',
        prompt: 'P?',
      }).ok,
    ).toBe(false);

    expect(
      validateQuestionBankInput({
        topic: 'TIK',
        visibility: 'public',
        question_type: 'short_answer',
        prompt: 'P?',
      }).ok,
    ).toBe(false);

    expect(
      validateQuestionBankInput({
        topic: 'TIK',
        question_type: 'mc',
        prompt: 'P?',
        points: 10.5,
        options: [
          { id: 'a', text: 'A' },
          { id: 'b', text: 'B' },
        ],
        correctOptionId: 'a',
      }).ok,
    ).toBe(false);

    expect(
      validateQuestionBankInput({
        topic: 'TIK',
        question_type: 'mc',
        prompt: 'P?',
        points: 10,
        options: [
          { id: 'a', text: 'A' },
          { id: 'b', text: 'B' },
        ],
        correctOptionId: 'z',
      }).ok,
    ).toBe(false);
  });

  test('quizQuestionToBankFields round-trips all 4 question types losslessly', () => {
    const sampleQuestions: QuizQuestion[] = [
      {
        id: 'orig_mc',
        type: 'mc',
        prompt: 'MC Prompt',
        points: 10,
        options: [
          { id: 'o1', text: 'Opt 1' },
          { id: 'o2', text: 'Opt 2' },
        ],
        correctOptionId: 'o2',
      },
      {
        id: 'orig_ms',
        type: 'ms',
        prompt: 'MS Prompt',
        points: 15,
        options: [
          { id: 'o1', text: 'Opt 1' },
          { id: 'o2', text: 'Opt 2' },
          { id: 'o3', text: 'Opt 3' },
        ],
        correctOptionIds: ['o1', 'o3'],
      },
      {
        id: 'orig_match',
        type: 'matching',
        prompt: 'Match Prompt',
        points: 20,
        leftItems: [
          { id: 'l1', text: 'L1' },
          { id: 'l2', text: 'L2' },
        ],
        rightItems: [
          { id: 'r1', text: 'R1' },
          { id: 'r2', text: 'R2' },
          { id: 'r3', text: 'Distractor' },
        ],
        correctPairs: { l1: 'r2', l2: 'r1' },
      },
      {
        id: 'orig_sa',
        type: 'short_answer',
        prompt: 'SA Prompt',
        points: 25,
        rubric: 'Rubric text',
      },
    ];

    for (const q of sampleQuestions) {
      const encoded = quizQuestionToBankFields(q);
      const row: QuestionBankRow = {
        id: q.id,
        owner_id: 'u1',
        visibility: 'private',
        grade_level: '8',
        topic: 'TIK',
        difficulty: 'sedang',
        ...encoded,
        tags: '',
        usage_count: 0,
        created_at: 1,
        updated_at: 1,
      };
      const restored = bankRowToQuizQuestion(row, { freshIds: false });
      expect(restored).toEqual(q);
    }
  });

  test('bankRowToQuizQuestion with freshIds remaps all IDs and stays gradable', () => {
    const mcRow: QuestionBankRow = {
      id: 'bank_mc_1',
      owner_id: 'u1',
      visibility: 'mgmp',
      grade_level: '8',
      topic: 'Sistem Komputer',
      difficulty: 'mudah',
      question_type: 'mc',
      prompt: 'Apa itu RAM?',
      options_json: JSON.stringify([
        { id: 'a', text: 'Random Access Memory' },
        { id: 'b', text: 'Read Always Memory' },
      ]),
      answer_key_json: JSON.stringify({ correctOptionId: 'a' }),
      points: 10,
      tags: '',
      usage_count: 0,
      created_at: 1,
      updated_at: 1,
    };

    const snap = bankRowToQuizQuestion(mcRow, { freshIds: true });
    expect(snap.id).not.toBe(mcRow.id);
    if (snap.type === 'mc') {
      expect(snap.options[0].id).not.toBe('a');
      expect(snap.correctOptionId).toBe(snap.options[0].id);
      const scored = scoreQuizSubmission([snap], { [snap.id]: snap.correctOptionId }, 100);
      expect(scored.finalScore).toBe(100);
    }

    const matchRow: QuestionBankRow = {
      id: 'bank_match_1',
      owner_id: 'u1',
      visibility: 'mgmp',
      grade_level: '8',
      topic: 'Jaringan',
      difficulty: 'sedang',
      question_type: 'matching',
      prompt: 'Pasangkan:',
      options_json: JSON.stringify({
        leftItems: [
          { id: 'l1', text: 'LAN' },
          { id: 'l2', text: 'WAN' },
        ],
        rightItems: [
          { id: 'r1', text: 'Lokal' },
          { id: 'r2', text: 'Luas' },
        ],
      }),
      answer_key_json: JSON.stringify({ correctPairs: { l1: 'r1', l2: 'r2' } }),
      points: 20,
      tags: '',
      usage_count: 0,
      created_at: 1,
      updated_at: 1,
    };

    const matchSnap = bankRowToQuizQuestion(matchRow, { freshIds: true });
    expect(matchSnap.id).not.toBe(matchRow.id);
    if (matchSnap.type === 'matching') {
      expect(matchSnap.leftItems[0].id).not.toBe('l1');
      expect(matchSnap.rightItems[0].id).not.toBe('r1');
      const scored = scoreQuizSubmission([matchSnap], { [matchSnap.id]: matchSnap.correctPairs }, 100);
      expect(scored.finalScore).toBe(100);
    }
  });

  test('parseQuestionBankTsv parses header + all 4 types and reports line errors', () => {
    const tsv = [
      'type\ttopic\tdifficulty\tgrade_level\tpoints\tprompt\toptions\tanswer_key\ttags',
      'mc\tTIK\tmudah\t8\t10\tIbu kota Indonesia?\tJakarta|Bandung|Surabaya\tA\tgeografi',
      'ms\tSistem Komputer\tsedang\t8\t15\tPerangkat output?\tMonitor|Printer|Mouse\tA,B\toutput',
      'matching\tJaringan\tsulit\t9\t20\tPasangkan!\tHTTP=Web|SMTP=Email|=Pengecoh\t\tjaringan',
      'short_answer\tAlgoritma\tsedang\t7\t20\tApa itu looping?\t\tPerulangan instruksi\tloop',
      'badtype\tTIK\tmudah\t8\t10\tInvalid row\t\t\t',
    ].join('\n');

    const res = parseQuestionBankTsv(tsv);
    expect(res.items).toHaveLength(4);
    expect(res.errors).toHaveLength(1);
    expect(res.errors[0].line).toBe(6);

    for (const item of res.items) {
      expect(validateQuestionBankInput(item).ok).toBe(true);
    }
  });
});
