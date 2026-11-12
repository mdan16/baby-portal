import { error } from '@sveltejs/kit';
import { isTimelineKind, TIMELINE_KINDS, type TimelineKind } from '#lib/format.ts';
import { resolveChild } from '#lib/server/domain/read/children.ts';
import { timeline } from '#lib/server/domain/read/timeline.ts';
import { isDate, jstDateOf } from '#lib/server/domain/time.ts';
import { db } from '#lib/server/portal/context.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
  const now = new Date();
  const today = jstDateOf(now);
  const date = url.searchParams.get('date') ?? today;
  if (!isDate(date) || date > today) error(404, '日付が見つかりません');
  const raw = url.searchParams.getAll('kind');
  if (!raw.every(isTimelineKind)) error(404, '分類が見つかりません');
  // 並びを分類の定義の順にそろえる（リンクを毎回同じ形にする）
  const kinds = TIMELINE_KINDS.map((k) => k.key).filter((k) => (raw as TimelineKind[]).includes(k));
  const { children, child } = await resolveChild(db(), url.searchParams.get('child'));
  return {
    user: locals.user,
    children,
    child,
    today,
    kinds,
    kindTabs: TIMELINE_KINDS.map((k) => ({ key: k.key, label: k.label })),
    timeline: child ? await timeline(db(), child.id, date, kinds, now) : null,
  };
};
