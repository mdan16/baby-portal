import { inviteUser } from '#lib/server/auth/webauthn.ts';
import { db, rp } from '#lib/server/portal/context.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params }) => {
  const user = await inviteUser({ sql: db(), rp: rp(), now: new Date() }, params.token);
  return { displayName: user?.displayName ?? null };
};
