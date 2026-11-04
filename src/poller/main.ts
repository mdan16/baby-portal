// poller CronJob のエントリ。poller ロールで接続する
import postgres from 'postgres';
import { createLogger } from '../lib/server/log.ts';
import { feedUrlFromEnv, runPoller } from './run.ts';

const logger = createLogger();
const url = process.env.DATABASE_URL;
if (!url) {
  logger.fatal('DATABASE_URL is not set');
  process.exit(1);
}

const sql = postgres(url, { max: 1, onnotice: () => {} });
try {
  // 取得の失敗は DB に記録済みの想定内の結果なので、終了コードは 0
  await runPoller({ sql, logger, feedUrl: feedUrlFromEnv(process.env) });
} catch (e) {
  // 想定外（DB 接続など）。メッセージにURLは含まれないが、念のためロガーで伏せる
  logger.fatal({ err: e }, 'poller crashed');
  process.exitCode = 1;
} finally {
  await sql.end();
}
