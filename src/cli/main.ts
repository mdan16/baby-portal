// 管理用 CLI。app_owner で接続する（docs/design.md 4.2.2）
import { parseArgs } from 'node:util';
import postgres from 'postgres';
import { feedUrlEnvName } from '../poller/run.ts';
import { childAdd, CliError, feedRotated, feedStatus } from './commands.ts';

const USAGE = `usage:
  cli child add --slug <slug> --name <表示名> [--birth-date YYYY-MM-DD]
  cli feed rotated --child <slug> --issued-at YYYY-MM-DD
  cli feed status`;

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    slug: { type: 'string' },
    name: { type: 'string' },
    'birth-date': { type: 'string' },
    child: { type: 'string' },
    'issued-at': { type: 'string' },
  },
});

const url = process.env.DATABASE_URL;
if (!url) {
  console.error('DATABASE_URL が未設定です');
  process.exit(1);
}

const sql = postgres(url, { max: 1, onnotice: () => {} });
try {
  const command = positionals.join(' ');
  switch (command) {
    case 'child add': {
      const child = await childAdd(sql, { slug: values.slug, name: values.name, birthDate: values['birth-date'] });
      console.log(`登録しました（id=${child.id}）。Secret に ${feedUrlEnvName(values.slug!)} を追加してください`);
      break;
    }
    case 'feed rotated':
      await feedRotated(sql, { child: values.child, issuedAt: values['issued-at'] });
      console.log('記録しました。次の poller の実行で取得されます');
      break;
    case 'feed status':
      console.table(await feedStatus(sql));
      break;
    default:
      console.error(USAGE);
      process.exitCode = 2;
  }
} catch (e) {
  if (e instanceof CliError) {
    console.error(e.message);
    process.exitCode = 2;
  } else {
    throw e;
  }
} finally {
  await sql.end();
}
