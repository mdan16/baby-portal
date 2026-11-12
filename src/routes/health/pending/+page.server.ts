import { listPendingCards } from '#lib/server/domain/health/card.ts';
import { db } from '#lib/server/portal/context.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => ({
  user: locals.user,
  cards: await listPendingCards(db()),
});
