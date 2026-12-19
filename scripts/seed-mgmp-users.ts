import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { hashPassword } from '../src/lib/auth.ts';

interface SeedUser {
  username: string;
  role: 'ADMIN' | 'TEACHER';
  displayName: string;
  password: string;
  mustChangePassword: 0 | 1;
}

function sqlEscape(value: string): string {
  return value.replace(/'/g, "''");
}

function parseArgs(argv: string[]): { targetFlag: '--local' | '--remote'; resetPasswords: boolean } {
  const flags = argv.slice(2);
  let target: '--local' | '--remote' | null = null;
  let resetPasswords = false;

  for (const flag of flags) {
    if (flag === '--local' || flag === '--remote') {
      if (target && target !== flag) {
        throw new Error('Cannot specify both --local and --remote');
      }
      target = flag;
    } else if (flag === '--reset-passwords') {
      resetPasswords = true;
    } else {
      throw new Error(
        `Unknown argument: ${flag}. Usage: npx tsx scripts/seed-mgmp-users.ts [--local|--remote] [--reset-passwords]`,
      );
    }
  }

  return { targetFlag: target ?? '--local', resetPasswords };
}

async function main() {
  const { targetFlag, resetPasswords } = parseArgs(process.argv);

  const envAdminPass = process.env.SEED_ADMIN_PASS?.trim();
  const envTeacherPass = process.env.SEED_TEACHER_PASS?.trim();

  if (targetFlag === '--remote' && (!envAdminPass || !envTeacherPass)) {
    throw new Error(
      'Refusing to run with --remote without both SEED_ADMIN_PASS and SEED_TEACHER_PASS set in environment.',
    );
  }

  const adminPass = envAdminPass || 'onekutalms2026';
  const teacherPass = envTeacherPass || '12345678';

  const seedUsers: SeedUser[] = [
    {
      username: 'admin',
      role: 'ADMIN',
      displayName: 'Admin MGMP Informatika',
      password: adminPass,
      mustChangePassword: 0,
    },
    {
      username: 'nanditha',
      role: 'TEACHER',
      displayName: 'Putu Nanditha Nayottama',
      password: teacherPass,
      mustChangePassword: 1,
    },
    {
      username: 'madesuardana',
      role: 'TEACHER',
      displayName: 'Made Suardana',
      password: teacherPass,
      mustChangePassword: 1,
    },
    {
      username: 'ariek',
      role: 'TEACHER',
      displayName: 'Ariek',
      password: teacherPass,
      mustChangePassword: 1,
    },
  ];

  const statements: string[] = [];
  const createdAt = Date.now();

  for (const u of seedUsers) {
    const { hash, salt } = await hashPassword(u.password);
    const id = crypto.randomUUID();
    if (resetPasswords) {
      statements.push(
        `INSERT INTO users (id, username, password_hash, salt, created_at, display_name, role, is_active, must_change_password) ` +
          `VALUES ('${sqlEscape(id)}', '${sqlEscape(u.username)}', '${sqlEscape(hash)}', '${sqlEscape(salt)}', ${createdAt}, '${sqlEscape(u.displayName)}', '${u.role}', 1, ${u.mustChangePassword}) ` +
          `ON CONFLICT(username) DO UPDATE SET ` +
          `display_name = excluded.display_name, ` +
          `role = excluded.role, ` +
          `password_hash = excluded.password_hash, ` +
          `salt = excluded.salt, ` +
          `is_active = excluded.is_active, ` +
          `must_change_password = excluded.must_change_password;`,
      );
      statements.push(
        `DELETE FROM sessions WHERE user_id = (SELECT id FROM users WHERE username = '${sqlEscape(u.username)}');`,
      );
    } else {
      statements.push(
        `INSERT INTO users (id, username, password_hash, salt, created_at, display_name, role, is_active, must_change_password) ` +
          `VALUES ('${sqlEscape(id)}', '${sqlEscape(u.username)}', '${sqlEscape(hash)}', '${sqlEscape(salt)}', ${createdAt}, '${sqlEscape(u.displayName)}', '${u.role}', 1, ${u.mustChangePassword}) ` +
          `ON CONFLICT(username) DO NOTHING;`,
      );
    }
  }

  statements.push(
    `UPDATE classrooms SET teacher_id = (SELECT id FROM users WHERE username = 'nanditha') WHERE teacher_id IS NULL;`,
  );

  const sqlPath = path.join(os.tmpdir(), `seed-mgmp-users-${crypto.randomUUID()}.sql`);
  fs.writeFileSync(sqlPath, `${statements.join('\n')}\n`, 'utf8');

  try {
    console.log(`Seeding MGMP users into TMS_DB (${targetFlag})...`);
    execFileSync(
      'npx',
      ['wrangler', 'd1', 'execute', 'TMS_DB', targetFlag, '--file', sqlPath],
      {
        stdio: 'inherit',
        shell: process.platform === 'win32',
      },
    );
    console.log(`Seeded ${seedUsers.length} MGMP accounts and assigned unowned classrooms to nanditha.`);
  } finally {
    if (fs.existsSync(sqlPath)) {
      fs.unlinkSync(sqlPath);
    }
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
