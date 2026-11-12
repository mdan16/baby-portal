import { pendingCount } from '#lib/server/domain/health/card.ts';
import { KINDS } from '#lib/server/domain/health/kinds.ts';
import { kindParam, kindTabs } from '#lib/server/domain/health/page.ts';
import { resolveChild } from '#lib/server/domain/read/children.ts';
import { listRecords, refLabelsFor, toListItem } from '#lib/server/domain/health/read.ts';
import { db } from '#lib/server/portal/context.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
  const kind = kindParam(url.searchParams.get('kind'));
  const { children, child } = await resolveChild(db(), url.searchParams.get('child'));
  const rows = child ? await listRecords(db(), kind, child.id) : [];
  const refs = await refLabelsFor(db(), kind, rows);
  return {
    user: locals.user,
    kind,
    kindLabel: KINDS[kind].label,
    tabs: kindTabs,
    children,
    child,
    items: rows.map((r) => toListItem(kind, r, refs)),
    pending: await pendingCount(db()),
  };
};
