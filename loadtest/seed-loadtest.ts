/**
 * Ticket T8B — Disposable Load Test Fixture Seeder
 *
 * Defaults strictly to `--local`. Touching `--remote` requires BOTH `--remote`
 * AND `--allow-remote`, and strictly scopes all rows to `LT*` disposable records.
 *
 * Usage:
 *   npx tsx loadtest/seed-loadtest.ts [--local | --remote --allow-remote]
 *       [--base-url <url>] [--count <1..1000>] [--code <LT...>] [--token <TOKEN>]
 */

import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { hashPassword } from '../src/lib/auth.ts';
import { validateQuizQuestions } from '../src/lib/quiz.ts';

const CLASSROOM_NAME = 'VIII.LOADTEST';
const TEMPLATE_TITLE = '[LOADTEST] Kuis Konkurensi 10 Soal';
const LOCAL_OWNER_USERNAME = 'loadtest_owner';
const DEFAULT_LOCAL_URL = 'http://127.0.0.1:8788';
const DEFAULT_REMOTE_URL = 'https://tms.nanpersonal.my.id';
const DEFAULT_CODE = 'LTQUIZ01';
const DEFAULT_TOKEN = 'LT2026';
const DEFAULT_COUNT = 300;
const CHUNK_SIZE = 50;
const BIRTH_DATE_ISO = '2012-08-15';
const BIRTH_DATE_INPUT = '15082012';

interface CliOptions {
  target: '--local' | '--remote';
  allowRemote: boolean;
  baseUrl: string;
  count: number;
  code: string;
  token: string;
}

function sqlEscape(value: string): string {
  return value.replace(/'/g, "''");
}

function sqlVal(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return 'NULL';
  if (typeof value === 'number') return String(value);
  return `'${sqlEscape(value)}'`;
}

function parseArgs(argv: string[]): CliOptions {
  const args = argv.slice(2);
  let target: '--local' | '--remote' = '--local';
  let sawLocal = false;
  let sawRemote = false;
  let allowRemote = false;
  let baseUrl: string | null = null;
  let count = DEFAULT_COUNT;
  let code = DEFAULT_CODE;
  let token = DEFAULT_TOKEN;

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--local') {
      sawLocal = true;
      target = '--local';
    } else if (arg === '--remote') {
      sawRemote = true;
      target = '--remote';
    } else if (arg === '--allow-remote') {
      allowRemote = true;
    } else if (arg === '--base-url' && i + 1 < args.length) {
      baseUrl = args[++i].trim().replace(/\/+$/, '');
    } else if (arg === '--count' && i + 1 < args.length) {
      count = Number(args[++i]);
    } else if (arg === '--code' && i + 1 < args.length) {
      code = args[++i].trim().toUpperCase();
    } else if (arg === '--token' && i + 1 < args.length) {
      token = args[++i].trim().toUpperCase();
    } else {
      throw new Error(
        `Unknown or incomplete argument "${arg}".\n` +
          'Usage: npx tsx loadtest/seed-loadtest.ts [--local | --remote --allow-remote] [--base-url <url>] [--count <1..1000>] [--code <LT...>] [--token <TOKEN>]',
      );
    }
  }

  if (sawLocal && sawRemote) {
    throw new Error('Cannot specify both --local and --remote.');
  }

  if (target === '--remote' && !allowRemote) {
    throw new Error(
      'SAFETY GUARD: Refusing to run against --remote without explicit --allow-remote flag.\n' +
        'Pass both --remote --allow-remote only when intentionally running Stage 2 against disposable LT* data.',
    );
  }

  if (!/^LT[A-Z0-9_-]+$/i.test(code)) {
    throw new Error(`SAFETY GUARD: Assignment code "${code}" must start with "LT" (disposable prefix).`);
  }

  if (!Number.isInteger(count) || count < 1 || count > 1000) {
    throw new Error(`--count must be an integer between 1 and 1000 (got "${count}").`);
  }

  if (!/^[A-Z0-9]{4,16}$/i.test(token)) {
    throw new Error(`--token must be 4-16 alphanumeric characters (got "${token}").`);
  }

  const resolvedUrl =
    baseUrl ?? (target === '--remote' ? DEFAULT_REMOTE_URL : DEFAULT_LOCAL_URL);

  return { target, allowRemote, baseUrl: resolvedUrl, count, code, token };
}

function getWranglerEnv(): NodeJS.ProcessEnv {
  const xdgFallback = path.join(os.tmpdir(), 'tms-wrangler-xdg');
  fs.mkdirSync(xdgFallback, { recursive: true });
  return {
    ...process.env,
    XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME || xdgFallback,
  };
}

function getWranglerBin(rootDir: string): string {
  return path.join(rootDir, 'node_modules', 'wrangler', 'bin', 'wrangler.js');
}

function stripExplicitTransactions(sql: string): string {
  return sql
    .split(/\r?\n/)
    .filter((line) => !/^\s*(BEGIN(\s+(DEFERRED|IMMEDIATE|EXCLUSIVE))?(\s+TRANSACTION)?|COMMIT(\s+TRANSACTION)?|END(\s+TRANSACTION)?|ROLLBACK(\s+TRANSACTION)?)\s*;?\s*$/i.test(line))
    .join('\n');
}

function runD1File(rootDir: string, target: '--local' | '--remote', sqlContent: string): void {
  const tmpFile = path.join(os.tmpdir(), `tms-lt-seed-${crypto.randomUUID()}.sql`);
  const sanitizedSql = stripExplicitTransactions(sqlContent);
  fs.writeFileSync(tmpFile, `${sanitizedSql}\n`, 'utf8');
  try {
    const res = spawnSync(
      process.execPath,
      [getWranglerBin(rootDir), 'd1', 'execute', 'TMS_DB', target, '--yes', '--file', tmpFile],
      {
        cwd: rootDir,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        shell: false,
        env: getWranglerEnv(),
      },
    );
    if (res.stdout) process.stdout.write(res.stdout);
    if (res.stderr) process.stderr.write(res.stderr);
    if (res.error) {
      throw res.error;
    }
    if (res.status !== 0) {
      const combined = `${res.stdout ?? ''}\n${res.stderr ?? ''}`;
      // Node 26 turns Wrangler 4.15.2's unclosed FileHandle GC warning into ERR_INVALID_STATE
      // AFTER D1 execution finishes; allow fallback strictly to the post-seed DB count assertion below.
      if (!/A FileHandle object was closed during garbage collection/i.test(combined)) {
        throw new Error(`wrangler d1 execute (${target} --file) failed with exit code ${res.status}`);
      }
      console.warn('Warning: Wrangler exited with Node 26 FileHandle GC error; verifying actual D1 row counts...');
    }
  } finally {
    if (fs.existsSync(tmpFile)) {
      fs.unlinkSync(tmpFile);
    }
  }
}

function queryD1Json(rootDir: string, target: '--local' | '--remote', sqlQuery: string): any[] {
  const res = spawnSync(
    process.execPath,
    [getWranglerBin(rootDir), 'd1', 'execute', 'TMS_DB', target, '--yes', '--json', '--command', sqlQuery],
    {
      cwd: rootDir,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      shell: false,
      env: getWranglerEnv(),
    },
  );
  if (res.error) {
    if (res.stdout) process.stderr.write(res.stdout);
    if (res.stderr) process.stderr.write(res.stderr);
    throw res.error;
  }
  if (res.status !== 0) {
    if (res.stdout) process.stderr.write(res.stdout);
    if (res.stderr) process.stderr.write(res.stderr);
    throw new Error(`wrangler d1 execute (${target} --json --command) failed with exit code ${res.status}`);
  }
  const stdout = res.stdout ?? '';
  const jsonStart = stdout.indexOf('[');
  const jsonEnd = stdout.lastIndexOf(']');
  if (jsonStart === -1 || jsonEnd === -1 || jsonEnd < jsonStart) {
    if (res.stdout) process.stderr.write(res.stdout);
    if (res.stderr) process.stderr.write(res.stderr);
    throw new Error('Could not locate JSON array in wrangler d1 execute output.');
  }
  try {
    const parsed = JSON.parse(stdout.slice(jsonStart, jsonEnd + 1));
    return parsed?.[0]?.results ?? [];
  } catch (err) {
    if (res.stdout) process.stderr.write(res.stdout);
    if (res.stderr) process.stderr.write(res.stderr);
    throw new Error(`Failed to parse wrangler JSON output: ${err instanceof Error ? err.message : String(err)}`);
  }
}

function buildTenQuestionQuiz() {
  const questions = [
    // 4 Multiple Choice (10 pts each)
    {
      id: 'lt_q1',
      type: 'mc',
      prompt: '[LT-1] Langkah-langkah terurut untuk menyelesaikan masalah disebut?',
      points: 10,
      options: [
        { id: 'a', text: 'Kompilasi' },
        { id: 'b', text: 'Algoritma' },
        { id: 'c', text: 'Enkripsi' },
        { id: 'd', text: 'Debug' },
      ],
      correctOptionId: 'b',
    },
    {
      id: 'lt_q2',
      type: 'mc',
      prompt: '[LT-2] Memecah persoalan kompleks menjadi sub-bagian kecil disebut?',
      points: 10,
      options: [
        { id: 'a', text: 'Dekomposisi' },
        { id: 'b', text: 'Iterasi' },
        { id: 'c', text: 'Sortir' },
        { id: 'd', text: 'Kompresi' },
      ],
      correctOptionId: 'a',
    },
    {
      id: 'lt_q3',
      type: 'mc',
      prompt: '[LT-3] Perangkat yang memproses instruksi program pada komputer adalah?',
      points: 10,
      options: [
        { id: 'a', text: 'Monitor' },
        { id: 'b', text: 'Keyboard' },
        { id: 'c', text: 'CPU' },
        { id: 'd', text: 'Printer' },
      ],
      correctOptionId: 'c',
    },
    {
      id: 'lt_q4',
      type: 'mc',
      prompt: '[LT-4] Format file standar untuk pertukaran data tabel sederhana adalah?',
      points: 10,
      options: [
        { id: 'a', text: 'MP3' },
        { id: 'b', text: 'PNG' },
        { id: 'c', text: 'WAV' },
        { id: 'd', text: 'CSV' },
      ],
      correctOptionId: 'd',
    },
    // 2 Multiple Select (10 pts each)
    {
      id: 'lt_q5',
      type: 'ms',
      prompt: '[LT-5] Pilih semua yang termasuk pilar Berpikir Komputasional!',
      points: 10,
      options: [
        { id: 'a', text: 'Dekomposisi' },
        { id: 'b', text: 'Pengenalan Pola' },
        { id: 'c', text: 'Pencetakan Kertas' },
        { id: 'd', text: 'Abstraksi' },
      ],
      correctOptionIds: ['a', 'b', 'd'],
    },
    {
      id: 'lt_q6',
      type: 'ms',
      prompt: '[LT-6] Pilih dua perangkat keluaran (output)!',
      points: 10,
      options: [
        { id: 'a', text: 'Speaker' },
        { id: 'b', text: 'Scanner' },
        { id: 'c', text: 'Proyektor' },
        { id: 'd', text: 'Mikrofon' },
      ],
      correctOptionIds: ['a', 'c'],
    },
    // 2 Matching (10 pts each)
    {
      id: 'lt_q7',
      type: 'matching',
      prompt: '[LT-7] Pasangkan struktur data dengan karakteristik utamanya:',
      points: 10,
      leftItems: [
        { id: 'l1', text: 'Stack' },
        { id: 'l2', text: 'Queue' },
      ],
      rightItems: [
        { id: 'r1', text: 'LIFO (Last In First Out)' },
        { id: 'r2', text: 'FIFO (First In First Out)' },
      ],
      correctPairs: { l1: 'r1', l2: 'r2' },
    },
    {
      id: 'lt_q8',
      type: 'matching',
      prompt: '[LT-8] Pasangkan ekstensi file dengan jenisnya:',
      points: 10,
      leftItems: [
        { id: 'l1', text: '.xlsx' },
        { id: 'l2', text: '.png' },
      ],
      rightItems: [
        { id: 'r1', text: 'Spreadsheet' },
        { id: 'r2', text: 'Gambar raster' },
      ],
      correctPairs: { l1: 'r1', l2: 'r2' },
    },
    // 2 Short Answer (10 pts each)
    {
      id: 'lt_q9',
      type: 'short_answer',
      prompt: '[LT-9] Jelaskan fungsi utama dari abstraksi dalam pemecahan masalah.',
      points: 10,
      rubric: 'Menyaring informasi penting dan mengabaikan detail yang tidak relevan.',
    },
    {
      id: 'lt_q10',
      type: 'short_answer',
      prompt: '[LT-10] Sebutkan satu contoh penerapan algoritma di sekolah.',
      points: 10,
      rubric: 'Contoh prosedur berurutan yang jelas dan logis.',
    },
  ];

  const validated = validateQuizQuestions(questions);
  if (!validated.ok) {
    throw new Error(`Loadtest quiz failed validation: ${validated.error}`);
  }
  return validated;
}

async function main() {
  const opts = parseArgs(process.argv);
  const rootDir = path.resolve(import.meta.dirname, '..');
  const loadtestDir = path.resolve(import.meta.dirname);
  const configPath = path.join(loadtestDir, 'loadtest-config.json');

  const validatedQuiz = buildTenQuestionQuiz();
  const questionsJson = JSON.stringify(validatedQuiz.questions);
  const now = Date.now();

  console.log(`Seeding loadtest fixture into TMS_DB (${opts.target})...`);
  console.log(`  Classroom: ${CLASSROOM_NAME}`);
  console.log(`  Students:  LT0001..LT${String(opts.count).padStart(4, '0')} (${opts.count} rows)`);
  console.log(`  Quiz:      ${opts.code} / token=${opts.token} (10 questions, all 4 types)`);
  console.log(`  Base URL:  ${opts.baseUrl}`);

  // 1. Resolve prerequisites (active semester + owner user)
  let semRows = queryD1Json(
    rootDir,
    opts.target,
    'SELECT id FROM semesters WHERE is_active = 1 LIMIT 1;',
  );
  let userRows = queryD1Json(
    rootDir,
    opts.target,
    "SELECT id FROM users WHERE is_active = 1 ORDER BY CASE WHEN role = 'ADMIN' THEN 0 ELSE 1 END, created_at ASC LIMIT 1;",
  );

  if (opts.target === '--remote') {
    if (!semRows.length) {
      throw new Error('Remote D1 has no active semester. Aborting without mutating remote DB.');
    }
    if (!userRows.length) {
      throw new Error('Remote D1 has no active user. Aborting without mutating remote DB.');
    }
  } else {
    const prereqSql: string[] = [];
    if (!semRows.length) {
      prereqSql.push(
        "INSERT OR IGNORE INTO academic_years (name, is_active) VALUES ('2025/2026', 1);",
      );
      prereqSql.push(
        "INSERT OR IGNORE INTO semesters (academic_year_id, name, term_number, is_active) VALUES ((SELECT id FROM academic_years WHERE name = '2025/2026' LIMIT 1), 'Ganjil', 1, 1);",
      );
    }
    if (!userRows.length) {
      const cred = await hashPassword('LoadTestLocal123!');
      prereqSql.push(
        `INSERT OR IGNORE INTO users (id, username, password_hash, salt, created_at, display_name, role, is_active, must_change_password) ` +
          `VALUES ('lt-local-owner', '${LOCAL_OWNER_USERNAME}', ${sqlVal(cred.hash)}, ${sqlVal(cred.salt)}, ${now}, 'Loadtest Owner', 'ADMIN', 1, 0);`,
      );
    }
    if (prereqSql.length > 0) {
      runD1File(rootDir, opts.target, prereqSql.join('\n'));
      semRows = queryD1Json(
        rootDir,
        opts.target,
        'SELECT id FROM semesters WHERE is_active = 1 LIMIT 1;',
      );
      userRows = queryD1Json(
        rootDir,
        opts.target,
        "SELECT id FROM users WHERE is_active = 1 ORDER BY CASE WHEN role = 'ADMIN' THEN 0 ELSE 1 END, created_at ASC LIMIT 1;",
      );
    }
  }

  const activeSemesterId = Number(semRows[0].id);
  const ownerUserId = String(userRows[0].id);

  // 2. Idempotent LT*-only cleanup of previous loadtest rows before fresh insert
  const cleanupSql = [
    `DELETE FROM quiz_attempts WHERE assignment_id IN (SELECT id FROM quiz_assignments WHERE assignment_code LIKE 'LT%' OR classroom_id IN (SELECT id FROM classrooms WHERE name = ${sqlVal(CLASSROOM_NAME)}));`,
    `DELETE FROM quiz_attempts WHERE student_id IN (SELECT id FROM students WHERE nis LIKE 'LT%');`,
    `DELETE FROM scores WHERE student_id IN (SELECT id FROM students WHERE nis LIKE 'LT%');`,
    `DELETE FROM attendance_records WHERE classroom_id IN (SELECT id FROM classrooms WHERE name = ${sqlVal(CLASSROOM_NAME)}) OR student_id IN (SELECT id FROM students WHERE nis LIKE 'LT%');`,
    `DELETE FROM teaching_logs WHERE classroom_id IN (SELECT id FROM classrooms WHERE name = ${sqlVal(CLASSROOM_NAME)});`,
    `DELETE FROM schedules WHERE classroom_id IN (SELECT id FROM classrooms WHERE name = ${sqlVal(CLASSROOM_NAME)});`,
    `DELETE FROM quiz_assignments WHERE assignment_code LIKE 'LT%' OR classroom_id IN (SELECT id FROM classrooms WHERE name = ${sqlVal(CLASSROOM_NAME)});`,
    `DELETE FROM quiz_templates WHERE title LIKE '[LOADTEST]%';`,
    `DELETE FROM enrollments WHERE classroom_id IN (SELECT id FROM classrooms WHERE name = ${sqlVal(CLASSROOM_NAME)}) OR student_id IN (SELECT id FROM students WHERE nis LIKE 'LT%');`,
    `DELETE FROM students WHERE nis LIKE 'LT%';`,
    `DELETE FROM classrooms WHERE name = ${sqlVal(CLASSROOM_NAME)};`,
  ];

  // 3. Insert classroom, students (chunked), enrollments (chunked), template, assignment
  const seedSql: string[] = [
    ...cleanupSql,
    `INSERT INTO classrooms (semester_id, name, subject, teacher_id, grade_level) VALUES (${activeSemesterId}, ${sqlVal(CLASSROOM_NAME)}, 'Informatika', ${sqlVal(ownerUserId)}, 8);`,
  ];

  const studentsList: Array<{ nis: string; birthDate: string; isoBirthDate: string }> = [];
  for (let i = 1; i <= opts.count; i++) {
    const padded = String(i).padStart(4, '0');
    const nis = `LT${padded}`;
    studentsList.push({
      nis,
      birthDate: BIRTH_DATE_INPUT,
      isoBirthDate: BIRTH_DATE_ISO,
    });
  }

  for (let start = 0; start < studentsList.length; start += CHUNK_SIZE) {
    const chunk = studentsList.slice(start, start + CHUNK_SIZE);
    const values = chunk
      .map((s) => `(${sqlVal(s.nis)}, ${sqlVal(`Loadtest Siswa ${s.nis.slice(2)}`)}, ${sqlVal(s.isoBirthDate)})`)
      .join(', ');
    seedSql.push(`INSERT INTO students (nis, name, birth_date) VALUES ${values};`);
  }

  // Insert all enrollments in a single set-based statement (no N statements or UNION ALL limit)
  seedSql.push(
    `INSERT INTO enrollments (classroom_id, student_id, attendance_number) ` +
      `SELECT (SELECT id FROM classrooms WHERE name = ${sqlVal(CLASSROOM_NAME)} AND semester_id = ${activeSemesterId} LIMIT 1), ` +
      `s.id, CAST(SUBSTR(s.nis, 3) AS INTEGER) ` +
      `FROM students s WHERE s.nis LIKE 'LT%' AND LENGTH(s.nis) = 6 ORDER BY s.nis ASC;`,
  );

  seedSql.push(
    `INSERT INTO quiz_templates (created_by, grade_level, tp_id, title, questions_json, has_short_answer, is_shared, created_at) ` +
      `VALUES (${sqlVal(ownerUserId)}, 8, NULL, ${sqlVal(TEMPLATE_TITLE)}, ${sqlVal(questionsJson)}, ${validatedQuiz.hasShortAnswer ? 1 : 0}, 0, ${now});`,
  );

  seedSql.push(
    `INSERT INTO quiz_assignments (assignment_code, template_id, classroom_id, assessment_id, access_token, is_remedial, max_score_cap, expires_at, is_active) ` +
      `VALUES (${sqlVal(opts.code)}, ` +
      `(SELECT id FROM quiz_templates WHERE title = ${sqlVal(TEMPLATE_TITLE)} ORDER BY id DESC LIMIT 1), ` +
      `(SELECT id FROM classrooms WHERE name = ${sqlVal(CLASSROOM_NAME)} AND semester_id = ${activeSemesterId} LIMIT 1), ` +
      `NULL, ${sqlVal(opts.token)}, 0, NULL, NULL, 1);`,
  );

  runD1File(rootDir, opts.target, seedSql.join('\n'));

  // 4. Write loadtest-config.json (gitignored)
  const config = {
    target: opts.target === '--remote' ? 'remote' : 'local',
    baseUrl: opts.baseUrl,
    classroomName: CLASSROOM_NAME,
    templateTitle: TEMPLATE_TITLE,
    code: opts.code,
    token: opts.token,
    studentCount: studentsList.length,
    sampleAnswers: {
      lt_q1: 'b',
      lt_q2: 'a',
      lt_q3: 'c',
      lt_q4: 'd',
      lt_q5: ['a', 'b', 'd'],
      lt_q6: ['a', 'c'],
      lt_q7: { l1: 'r1', l2: 'r2' },
      lt_q8: { l1: 'r1', l2: 'r2' },
      lt_q9: 'Menyaring informasi penting agar fokus pada inti masalah.',
      lt_q10: 'Prosedur absensi pagi dan pembagian jadwal piket kelas.',
    },
    students: studentsList,
    generatedAt: new Date().toISOString(),
  };

  fs.writeFileSync(configPath, `${JSON.stringify(config, null, 2)}\n`, 'utf8');

  // 5. Verify seeded counts
  const verify = queryD1Json(
    rootDir,
    opts.target,
    `SELECT ` +
      `(SELECT COUNT(*) FROM classrooms WHERE name = ${sqlVal(CLASSROOM_NAME)}) AS classrooms, ` +
      `(SELECT COUNT(*) FROM students WHERE nis LIKE 'LT%') AS students, ` +
      `(SELECT COUNT(*) FROM enrollments WHERE classroom_id IN (SELECT id FROM classrooms WHERE name = ${sqlVal(CLASSROOM_NAME)})) AS enrollments, ` +
      `(SELECT COUNT(*) FROM quiz_templates WHERE title LIKE '[LOADTEST]%') AS templates, ` +
      `(SELECT COUNT(*) FROM quiz_assignments WHERE assignment_code = ${sqlVal(opts.code)}) AS assignments;`,
  );

  console.log('Seed verification:', verify[0] ?? verify);
  const v = verify[0] ?? {};
  if (
    Number(v.classrooms) !== 1 ||
    Number(v.students) !== opts.count ||
    Number(v.enrollments) !== opts.count ||
    Number(v.templates) !== 1 ||
    Number(v.assignments) !== 1
  ) {
    throw new Error(`Seed verification mismatch (expected 1 classroom, ${opts.count} students/enrollments, 1 template, 1 assignment): ${JSON.stringify(v)}`);
  }
  console.log(`Config written to ${configPath}`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
