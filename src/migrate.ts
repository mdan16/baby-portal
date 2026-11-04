// migrate Job のエントリ。app_owner で接続する
import { ROLE_PASSWORD_ENV, runMigrations } from './lib/server/db/migrate.ts';

const url = process.env.DATABASE_URL;
if (!url) {
  console.error('DATABASE_URL が未設定です');
  process.exit(1);
}

const passwords = Object.fromEntries(
  Object.entries(ROLE_PASSWORD_ENV).map(([role, env]) => [role, process.env[env]]),
);

await runMigrations(url, { passwords });
console.log('migrations applied');
