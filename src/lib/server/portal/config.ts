// portal の設定（docs/design.md 5.1.1）。最初に使うときに process.env を検証する
import { z } from 'zod';

const schema = z.object({
  DATABASE_URL: z.string().startsWith('postgres://'),
  PORTAL_ORIGIN: z.url().refine((v) => new URL(v).origin === v, 'パスや末尾の / を付けない'),
});

export type PortalConfig = z.infer<typeof schema>;

let cached: PortalConfig | undefined;

// 失敗したときは変数の名前だけを出す（値は出さない）
export function loadConfig(env: Record<string, string | undefined> = process.env): PortalConfig {
  const result = schema.safeParse(env);
  if (!result.success) {
    const names = [...new Set(result.error.issues.map((i) => i.path.join('.')))].join(', ');
    throw new Error(`portal の環境変数が不正です：${names}`);
  }
  return result.data;
}

export function config(): PortalConfig {
  cached ??= loadConfig();
  return cached;
}
