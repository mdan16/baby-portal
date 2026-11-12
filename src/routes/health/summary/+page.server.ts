import { error } from '@sveltejs/kit';
import { KINDS, type Kind } from '#lib/server/domain/health/kinds.ts';
import { resolveChild } from '#lib/server/domain/read/children.ts';
import { displayValue } from '#lib/server/domain/health/read.ts';
import { healthSummary } from '#lib/server/domain/health/summary.ts';
import type { RecordRow } from '#lib/server/domain/health/write.ts';
import { jstDate } from '#lib/server/domain/read/alerts.ts';
import { db } from '#lib/server/portal/context.ts';
import type { PageServerLoad } from './$types';

// 1行：見出しと、値のある項目（見出しの列以外）
function line(kind: Kind, row: RecordRow, skip: string[] = []) {
  const def = KINDS[kind];
  return {
    id: row.id,
    title: String(row[def.title] ?? def.label),
    details: def.fields
      .filter((f) => f.key !== def.title && f.type !== 'ref' && !skip.includes(f.key))
      .filter((f) => row[f.key] !== null && row[f.key] !== undefined)
      .map((f) => `${f.label}：${displayValue(f, row[f.key])}`),
  };
}

export const load: PageServerLoad = async ({ locals, url }) => {
  const { children, child } = await resolveChild(db(), url.searchParams.get('child'));
  if (!child) error(404, '子どもが登録されていません');
  const now = new Date();
  const today = jstDate(now);
  const [info] = await db()<{ birth_date: string | null }[]>`
    select birth_date::text from piyolog.children where id = ${child.id}
  `;
  const s = await healthSummary(db(), child.id, today);
  return {
    user: locals.user,
    child,
    showChild: children.length > 1,
    birthDate: info?.birth_date ?? null,
    today,
    sections: [
      { title: 'いまの病気', items: s.current.map((r) => line('condition', r)) },
      { title: 'アレルギー', items: s.allergies.map((r) => line('allergy', r)) },
      { title: '服薬中の薬', items: s.medications.map((r) => line('medication', r)) },
      { title: '既往歴', items: s.past.map((r) => line('condition', r)) },
      { title: '予防接種', items: s.vaccinations.map((r) => line('vaccination', r, ['reaction_note'])) },
      { title: '最近の受診', items: s.visits.map((r) => line('visit', r)) },
    ],
  };
};
