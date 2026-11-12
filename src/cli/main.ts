// 管理用 CLI。app_owner で接続する（docs/design.md 4.2.2）
import { Readable } from 'node:stream';
import { parseArgs } from 'node:util';
import postgres from 'postgres';
import { feedUrlEnvName } from '../poller/run.ts';
import { childAdd, CliError, feedRotated, feedStatus, invite, piyologImport, userAdd } from './commands.ts';

const USAGE = `usage:
  cli child add --slug <slug> --name <表示名> [--birth-date YYYY-MM-DD]
  cli feed rotated --child <slug> --issued-at YYYY-MM-DD
  cli feed status
  cli user add --name <name> --display-name <表示名>
  cli invite --user <name>      （PORTAL_ORIGIN があれば URL で表示する）
  cli piyolog import --child <slug> [--dry-run] < テキストのエクスポート`;

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    slug: { type: 'string' },
    name: { type: 'string' },
    'birth-date': { type: 'string' },
    child: { type: 'string' },
    'issued-at': { type: 'string' },
    'display-name': { type: 'string' },
    user: { type: 'string' },
    'dry-run': { type: 'boolean' },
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
    case 'user add': {
      const user = await userAdd(sql, { name: values.name, displayName: values['display-name'] });
      console.log(`登録しました（id=${user.id}）。cli invite --user ${values.name} で招待を発行してください`);
      break;
    }
    case 'invite': {
      const created = await invite(sql, { user: values.user, origin: process.env.PORTAL_ORIGIN });
      console.log(`招待（1回限り、${created.expiresAt.toISOString()} まで）：\n${created.url}`);
      break;
    }
    case 'piyolog import': {
      const text = await new Response(Readable.toWeb(process.stdin) as ReadableStream).text();
      const dryRun = values['dry-run'] ?? false;
      const { byType, feedFrom, feedTo, ...counts } = await piyologImport(sql, { child: values.child, text, dryRun });
      console.log(dryRun ? '確認だけ（DB は変えていません）' : '取り込みました');
      console.log(
        feedFrom && feedTo
          ? `フィードの取得：${feedFrom.toISOString()} から。${feedTo.toISOString()} 以降は今のフィードに任せる`
          : 'フィードの取得：なし（全部を取り込む）',
      );
      console.table(counts);
      console.table(byType);
      break;
    }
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
