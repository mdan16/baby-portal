// 確認カードの「保存」（docs/design.md 6.7.5）。values は修正したときのフォームの全項目
import { json } from '@sveltejs/kit';
import { confirmPending } from '#lib/server/domain/health/pending.ts';
import { confirmBody, pendingId, readJson, respond } from '#lib/server/domain/health/pending-api.ts';
import { db } from '#lib/server/portal/context.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ params, request, locals }) => {
  const id = pendingId(params.id);
  const body = confirmBody.safeParse(await readJson(request));
  if (id === null || !body.success) return json({ error: 'bad_request' }, { status: 400 });
  return respond(db(), id, () => confirmPending(db(), { id, by: locals.user!.id, values: body.data.values, now: new Date() }));
};
