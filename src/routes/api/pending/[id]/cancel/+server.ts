// 確認カードの「取り消し」（docs/design.md 6.7.5）
import { json } from '@sveltejs/kit';
import { cancelPending } from '#lib/server/domain/health/pending.ts';
import { pendingId, readJson, respond } from '#lib/server/domain/health/pending-api.ts';
import { db } from '#lib/server/portal/context.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ params, request, locals }) => {
  const id = pendingId(params.id);
  // JSON 以外は受け付けない（他のサイトのフォームから送らせないため）
  if (id === null || (await readJson(request)) === undefined) return json({ error: 'bad_request' }, { status: 400 });
  return respond(db(), id, () => cancelPending(db(), { id, by: locals.user!.id, now: new Date() }));
};
