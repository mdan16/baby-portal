import { listConversations } from '#lib/server/chat/store.ts';
import { config } from '#lib/server/portal/config.ts';
import { db } from '#lib/server/portal/context.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => ({
  user: locals.user,
  available: Boolean(config().ANTHROPIC_API_KEY),
  conversations: await listConversations(db(), locals.user!.id),
});
