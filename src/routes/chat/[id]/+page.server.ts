import { error } from '@sveltejs/kit';
import { ConversationNotFound, getConversation, loadMessages } from '#lib/server/chat/store.ts';
import { toBubbles } from '#lib/server/chat/view.ts';
import { cardsForConversation } from '#lib/server/domain/health/card.ts';
import { config } from '#lib/server/portal/config.ts';
import { db } from '#lib/server/portal/context.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params, locals }) => {
  const id = Number(params.id);
  if (!Number.isSafeInteger(id) || id <= 0) error(404, '会話が見つかりません');
  try {
    // 他人の会話は見つからないものとして扱う
    const conversation = await getConversation(db(), locals.user!.id, id);
    return {
      user: locals.user,
      available: Boolean(config().ANTHROPIC_API_KEY),
      conversation,
      bubbles: toBubbles(await loadMessages(db(), id), await cardsForConversation(db(), id)),
    };
  } catch (e) {
    if (e instanceof ConversationNotFound) error(404, '会話が見つかりません');
    throw e;
  }
};
