import { error, fail } from '@sveltejs/kit';
import { changedFields, formValues, rowToValues } from '#lib/server/domain/health/form.ts';
import { KINDS, refFields, type Kind } from '#lib/server/domain/health/kinds.ts';
import { kindParam } from '#lib/server/domain/health/page.ts';
import { resolveChild } from '#lib/server/domain/read/children.ts';
import { displayValue, getRecord, historyWithChanges, refLabelsFor, refOptions } from '#lib/server/domain/health/read.ts';
import { deleteRecord, InvalidRecord, RecordNotFound, updateRecord, VersionConflict } from '#lib/server/domain/health/write.ts';
import { db } from '#lib/server/portal/context.ts';
import type { Actions, PageServerLoad } from './$types';

function idParam(v: string): number {
  const id = Number(v);
  if (!Number.isSafeInteger(id) || id <= 0) error(404, '記録が見つかりません');
  return id;
}

async function currentRow(kind: Kind, id: number) {
  const row = await getRecord(db(), kind, id);
  if (!row) error(404, '記録が見つかりません');
  return row;
}

export const load: PageServerLoad = async ({ locals, params }) => {
  const kind = kindParam(params.kind);
  const row = await currentRow(kind, idParam(params.id));
  const { children } = await resolveChild(db(), null);
  const refLabels = await refLabelsFor(db(), kind, [row]);
  const refs = Object.fromEntries(
    await Promise.all(refFields(kind).map(async (f) => [f.key, await refOptions(db(), f.ref!, row.child_id)] as const)),
  );
  return {
    user: locals.user,
    kind,
    kindLabel: KINDS[kind].label,
    fields: KINDS[kind].fields,
    id: row.id,
    version: row.version,
    deleted: row.deleted_at !== null,
    fromChat: row.source === 'chat',
    child: children.find((c) => c.id === row.child_id) ?? null,
    showChild: children.length > 1,
    view: KINDS[kind].fields.map((f) => ({ label: f.label, value: displayValue(f, row[f.key], refLabels.get(f.key)) })),
    values: rowToValues(kind, row),
    refs,
    history: await historyWithChanges(db(), kind, row.id),
  };
};

function version(fd: FormData): number {
  const v = Number(fd.get('_version'));
  if (!Number.isSafeInteger(v) || v <= 0) error(400);
  return v;
}

type Failure = { message: string; values?: Record<string, string>; errors?: Record<string, string> };
const failWith = (status: number, f: Failure) => fail(status, f);

// 項目の名前（visits.reason など）とぶつからないよう、フォームの制御用の名前は _ で始める
const reasonOf = (fd: FormData) => String(fd.get('_reason') ?? '').trim().slice(0, 200) || null;

export const actions: Actions = {
  update: async ({ locals, params, request }) => {
    const kind = kindParam(params.kind);
    const id = idParam(params.id);
    const fd = await request.formData();
    const values = formValues(kind, fd);
    try {
      const current = await currentRow(kind, id);
      const changes = changedFields(kind, current, values);
      if (Object.keys(changes).length === 0) return failWith(400, { values, message: '変更がありません' });
      await updateRecord(db(), { kind, id, expectedVersion: version(fd), changes, by: locals.user!.id, reason: reasonOf(fd) });
    } catch (e) {
      if (e instanceof InvalidRecord) return failWith(400, { values, errors: e.byField, message: '保存できませんでした。入力を確かめてください' });
      // 最新の値で開き直す（values を返さない）
      if (e instanceof VersionConflict) return failWith(409, { message: 'ほかの人が先に変更しました。最新の内容を表示しています' });
      if (e instanceof RecordNotFound) return failWith(409, { message: 'この記録は削除されています' });
      throw e;
    }
    return { saved: true };
  },
  delete: async ({ locals, params, request }) => {
    const kind = kindParam(params.kind);
    const id = idParam(params.id);
    const fd = await request.formData();
    try {
      await deleteRecord(db(), { kind, id, expectedVersion: version(fd), by: locals.user!.id, reason: reasonOf(fd) });
    } catch (e) {
      if (e instanceof VersionConflict) return failWith(409, { message: 'ほかの人が先に変更しました。最新の内容を表示しています' });
      if (e instanceof RecordNotFound) return failWith(409, { message: 'この記録は削除されています' });
      throw e;
    }
    return { deleted: true };
  },
};
