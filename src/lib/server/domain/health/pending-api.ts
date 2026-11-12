// 確認カードの API（docs/design.md 6.7.5）の共通部分
import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { getPendingCard } from './card.ts';
import { PendingNotFound, PendingResolved } from './pending.ts';
import { InvalidRecord, RecordNotFound, VersionConflict } from './write.ts';
import type postgres from 'postgres';

export const confirmBody = z.object({ values: z.record(z.string(), z.string()).optional() });

export function pendingId(v: string): number | null {
  const id = Number(v);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

export async function readJson(request: Request): Promise<unknown> {
  if (!request.headers.get('content-type')?.startsWith('application/json')) return undefined;
  return request.json().catch(() => undefined);
}

// 結果は更新後のカード。失敗は理由（と最新のカード）を返す
export async function respond(sql: postgres.Sql, id: number, run: () => Promise<unknown>) {
  try {
    await run();
  } catch (e) {
    const card = await getPendingCard(sql, id);
    if (e instanceof PendingNotFound) return json({ error: 'not_found', message: e.message }, { status: 404 });
    if (e instanceof InvalidRecord) return json({ error: 'invalid', message: e.message, errors: e.byField, card }, { status: 400 });
    if (e instanceof PendingResolved) return json({ error: 'resolved', message: e.message, card }, { status: 409 });
    if (e instanceof VersionConflict || e instanceof RecordNotFound) {
      return json(
        { error: 'conflict', message: '記録が先に変更されました。取り消してから、もう一度チャットで頼んでください', card },
        { status: 409 },
      );
    }
    throw e;
  }
  return json({ card: await getPendingCard(sql, id) });
}
