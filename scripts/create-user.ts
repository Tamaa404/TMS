import { hashPassword } from '../src/lib/auth.ts';
import { execSync } from 'child_process';

async function main() {
  const username = process.argv[2] || 'admin';
  const password = process.argv[3] || 'admin123';
  const target = process.argv[4] || 'both'; // 'local', 'remote', or 'both'

  console.log(`Generating credentials for username: "${username}"...`);
  const { hash, salt } = await hashPassword(password);
  const id = crypto.randomUUID();
  const createdAt = Date.now();

  const sql = `INSERT OR REPLACE INTO users (id, username, password_hash, salt, created_at) VALUES ('${id}', '${username}', '${hash}', '${salt}', ${createdAt});`;

  if (target === 'local' || target === 'both') {
    console.log('Seeding user to LOCAL D1 database...');
    try {
      execSync(`npx wrangler d1 execute TMS_DB --local --command "${sql}"`, { stdio: 'inherit' });
      console.log('✓ Successfully created user in local D1 database.');
    } catch (err: any) {
      console.error('Failed to seed local database:', err.message);
    }
  }

  if (target === 'remote' || target === 'both') {
    console.log('Seeding user to REMOTE D1 database...');
    try {
      execSync(`npx wrangler d1 execute TMS_DB --remote --command "${sql}"`, { stdio: 'inherit' });
      console.log('✓ Successfully created user in remote D1 database.');
    } catch (err: any) {
      console.error('Failed to seed remote database:', err.message);
    }
  }

  console.log('\n--- User Created ---');
  console.log(`Username: ${username}`);
  console.log(`Password: ${password}`);
  console.log('--------------------\n');
}

main().catch(console.error);
