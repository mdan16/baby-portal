import { error } from '@sveltejs/kit';
import { dayRecords } from '#lib/server/domain/read/piyolog.ts';
import { resolveChild } from '#lib/server/domain/read/children.ts';
import { isDate } from '#lib/server/domain/time.ts';
import { db } from '#lib/server/portal/context.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, params, url }) => {
  if (!isDate(params.date)) error(404, '日付が見つかりません');
  const { children, child } = await resolveChild(db(), url.searchParams.get('child'));
  if (!child) error(404, '子どもが登録されていません');
  const type = url.searchParams.get('type');
  const includeDeleted = url.searchParams.get('deleted') === '1';
  return {
    user: locals.user,
    children,
    child,
    date: params.date,
    type,
    includeDeleted,
    day: await dayRecords(db(), child.id, params.date, { type, includeDeleted }),
  };
};
