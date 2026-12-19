/**
 * Ticket T8B — Disposable Load Test Fixture Cleanup
 *
 * Defaults strictly to `--local`. Touching `--remote` requires BOTH `--remote`
 * AND `--allow-remote`. Strictly deletes only `LT*` / `VIII.LOADTEST` / `[LOADTEST]%` rows.
 *
 * Usage:
 *   npx tsx loadtest/cleanup-loadtest.ts [--local | --remote --allow-remote] [--keep-config]
 */

import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const CLASSROOM_NAME = 'VIII.LOADTEST';
const LOCAL_OWNER_USERNAME = 'loadtest_owner';

interface CliOptions {
  target: '--local' | '--remote';
  allowRemote: boolean;
  keepConfig: boolean;
}

function sqlEscape(value: string): string {
  return value.replace(/'/g, "''");
}

function parseArgs(argv: string[]): CliOptions {
  const args = argv.slice(2);
  let target: '--local' | '--remote' = '--local';
  let sawLocal = false;
  let sawRemote = false;
  let allowRemote = false;
  let keepConfig = false;

  for (const arg of args) {
    if (arg === '--local') {
      sawLocal = true;
      target = '--local';
    } else if (arg === '--remote') {
      sawRemote = true;
      target = '--remote';
    } else if (arg === '--allow-remote') {
      allowRemote = true;
    } else if (arg === '--keep-config') {
      keepConfig = true;
    } else {
      throw new Error(
        `Unknown argument "${arg}".\n` +
          'Usage: npx tsx loadtest/cleanup-loadtest.ts [--local | --remote --allow-remote] [--keep-config]',
      );
    }
  }

  if (sawLocal && sawRemote) {
    throw new Error('Cannot specify both --local and --remote.');
  }

  if (target === '--remote' && !allowRemote) {
    throw new Error(
      'SAFETY GUARD: Refusing to clean up --remote without explicit --allow-remote flag.',
    );
  }

  return { target, allowRemote, keepConfig };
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
  const tmpFile = path.join(os.tmpdir(), `tms-lt-clean-${crypto.randomUUID()}.sql`);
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

function main() {
  const opts = parseArgs(process.argv);
  const rootDir = path.resolve(import.meta.dirname, '..');
  const configPath = path.join(import.meta.dirname, 'loadtest-config.json');
  const cls = `'${sqlEscape(CLASSROOM_NAME)}'`;

  console.log(`Cleaning up disposable LT* loadtest records from TMS_DB (${opts.target})...`);

  const statements = [
    `DELETE FROM quiz_attempts WHERE assignment_id IN (SELECT id FROM quiz_assignments WHERE assignment_code LIKE 'LT%' OR classroom_id IN (SELECT id FROM classrooms WHERE name = ${cls}));`,
    `DELETE FROM quiz_attempts WHERE student_id IN (SELECT id FROM students WHERE nis LIKE 'LT%');`,
    `DELETE FROM scores WHERE student_id IN (SELECT id FROM students WHERE nis LIKE 'LT%');`,
    `DELETE FROM attendance_records WHERE classroom_id IN (SELECT id FROM classrooms WHERE name = ${cls}) OR student_id IN (SELECT id FROM students WHERE nis LIKE 'LT%');`,
    `DELETE FROM teaching_logs WHERE classroom_id IN (SELECT id FROM classrooms WHERE name = ${cls});`,
    `DELETE FROM schedules WHERE classroom_id IN (SELECT id FROM classrooms WHERE name = ${cls});`,
    `DELETE FROM quiz_assignments WHERE assignment_code LIKE 'LT%' OR classroom_id IN (SELECT id FROM classrooms WHERE name = ${cls});`,
    `DELETE FROM quiz_templates WHERE title LIKE '[LOADTEST]%';`,
    `DELETE FROM enrollments WHERE classroom_id IN (SELECT id FROM classrooms WHERE name = ${cls}) OR student_id IN (SELECT id FROM students WHERE nis LIKE 'LT%');`,
    `DELETE FROM students WHERE nis LIKE 'LT%';`,
    `DELETE FROM classrooms WHERE name = ${cls};`,
  ];

  // Clean up synthetic local fallback user only on --local and only if unreferenced
  if (opts.target === '--local') {
    statements.push(
      `DELETE FROM users WHERE username = '${LOCAL_OWNER_USERNAME}' ` +
        `AND NOT EXISTS (SELECT 1 FROM classrooms WHERE teacher_id = users.id) ` +
        `AND NOT EXISTS (SELECT 1 FROM quiz_templates WHERE created_by = users.id) ` +
        `AND NOT EXISTS (SELECT 1 FROM learning_objectives WHERE created_by = users.id) ` +
        `AND NOT EXISTS (SELECT 1 FROM attendance_records WHERE recorded_by = users.id) ` +
        `AND NOT EXISTS (SELECT 1 FROM teaching_logs WHERE teacher_id = users.id) ` +
        `AND NOT EXISTS (SELECT 1 FROM schedules WHERE teacher_id = users.id);`,
    );
  }

  runD1File(rootDir, opts.target, statements.join('\n'));

  const remaining = queryD1Json(
    rootDir,
    opts.target,
    `SELECT ` +
      `(SELECT COUNT(*) FROM classrooms WHERE name = ${cls}) AS classrooms, ` +
      `(SELECT COUNT(*) FROM students WHERE nis LIKE 'LT%') AS students, ` +
      `(SELECT COUNT(*) FROM enrollments WHERE student_id IN (SELECT id FROM students WHERE nis LIKE 'LT%')) AS enrollments, ` +
      `(SELECT COUNT(*) FROM quiz_templates WHERE title LIKE '[LOADTEST]%') AS templates, ` +
      `(SELECT COUNT(*) FROM quiz_assignments WHERE assignment_code LIKE 'LT%') AS assignments, ` +
      `(SELECT COUNT(*) FROM quiz_attempts WHERE student_id IN (SELECT id FROM students WHERE nis LIKE 'LT%')) AS attempts, ` +
      `(SELECT COUNT(*) FROM scores WHERE student_id IN (SELECT id FROM students WHERE nis LIKE 'LT%')) AS scores;`,
  );

  const row = remaining[0] ?? {};
  console.log('Remaining LT* counts:', row);

  const nonZero = Object.entries(row).filter(([, v]) => Number(v) !== 0);
  if (nonZero.length > 0) {
    throw new Error(`Cleanup verification failed — non-zero LT* rows remain: ${JSON.stringify(nonZero)}`);
  }

  if (!opts.keepConfig && fs.existsSync(configPath)) {
    fs.unlinkSync(configPath);
    console.log(`Removed ${configPath}`);
  }

  console.log('Cleanup complete — all LT* rows removed.');
}

main();
