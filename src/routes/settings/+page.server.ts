import { fail } from '@sveltejs/kit';
import { shareMemo } from '#lib/server/chat/store.ts';
import { monthlyCost, ownPasskeys, setShareMemo } from '#lib/server/domain/read/settings.ts';
import { db } from '#lib/server/portal/context.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => ({
  user: locals.user,
  shareMemo: await shareMemo(db()),
  cost: await monthlyCost(db(), new Date()),
  passkeys: await ownPasskeys(db(), locals.user!.id),
});

export const actions: Actions = {
  memo: async ({ request, locals }) => {
    const value = (await request.formData()).get('share');
    if (value !== 'on' && value !== 'off') return fail(400);
    await setShareMemo(db(), value === 'on', locals.user!.id, new Date());
    return { saved: true };
  },
};
