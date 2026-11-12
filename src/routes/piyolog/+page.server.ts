import { error } from '@sveltejs/kit';
import { importStatus, monthDays } from '#lib/server/domain/read/piyolog.ts';
import { resolveChild } from '#lib/server/domain/read/children.ts';
import { jstDateOf, isMonth } from '#lib/server/domain/time.ts';
import { db } from '#lib/server/portal/context.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
  const now = new Date();
  const month = url.searchParams.get('month') ?? jstDateOf(now).slice(0, 7);
  if (!isMonth(month)) error(404, '月の形が違います');
  const { children, child } = await resolveChild(db(), url.searchParams.get('child'));
  return {
    user: locals.user,
    children,
    child,
    month,
    status: child ? await importStatus(db(), child.id) : null,
    days: child ? await monthDays(db(), child.id, month, now) : null,
  };
};
