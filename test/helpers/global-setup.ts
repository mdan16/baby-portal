// DB が無いままテストが「成功」しないよう、最初に接続を確認する
import postgres from 'postgres';

export default async function () {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) {
    throw new Error('TEST_DATABASE_URL が未設定です。scripts/dev-db.sh を実行して表示された値を設定してください');
  }
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    await sql`select 1`;
  } finally {
    await sql.end();
  }
}
