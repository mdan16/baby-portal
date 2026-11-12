import { error, fail, redirect } from '@sveltejs/kit';
import { formValues, rowToValues } from '#lib/server/domain/health/form.ts';
import { KINDS, refFields } from '#lib/server/domain/health/kinds.ts';
import { kindParam } from '#lib/server/domain/health/page.ts';
import { resolveChild } from '#lib/server/domain/read/children.ts';
import { refOptions } from '#lib/server/domain/health/read.ts';
import { createRecord, InvalidRecord } from '#lib/server/domain/health/write.ts';
import { db } from '#lib/server/portal/context.ts';
import type { Actions, PageServerLoad } from './$types';

async function refsFor(kind: ReturnType<typeof kindParam>, childId: number) {
  return Object.fromEntries(
    await Promise.all(refFields(kind).map(async (f) => [f.key, await refOptions(db(), f.ref!, childId)] as const)),
  );
}

export const load: PageServerLoad = async ({ locals, params, url }) => {
  const kind = kindParam(params.kind);
  const { children, child } = await resolveChild(db(), url.searchParams.get('child'));
  if (!child) error(404, '子どもが登録されていません');
  return {
    user: locals.user,
    kind,
    kindLabel: KINDS[kind].label,
    fields: KINDS[kind].fields,
    values: rowToValues(kind, null),
    refs: await refsFor(kind, child.id),
    child,
    showChild: children.length > 1,
  };
};

export const actions: Actions = {
  default: async ({ locals, params, request, url }) => {
    const kind = kindParam(params.kind);
    const { child } = await resolveChild(db(), url.searchParams.get('child'));
    if (!child) error(404, '子どもが登録されていません');
    const values = formValues(kind, await request.formData());
    let id: number;
    try {
      const row = await createRecord(db(), { kind, childId: child.id, data: values, by: locals.user!.id, source: 'manual' });
      id = row.id;
    } catch (e) {
      if (e instanceof InvalidRecord) return fail(400, { values, errors: e.byField, message: e.message });
      throw e;
    }
    redirect(303, `/health/${kind}/${id}`);
  },
};
