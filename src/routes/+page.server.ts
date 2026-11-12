import { pendingCount } from '#lib/server/domain/health/card.ts';
import { getHome } from '#lib/server/domain/read/home.ts';
import { db } from '#lib/server/portal/context.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
  const now = new Date();
  return { home: await getHome(db(), now), now, user: locals.user, pending: await pendingCount(db()) };
};
