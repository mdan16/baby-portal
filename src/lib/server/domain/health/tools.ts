// 健康記録の読み取りツール（docs/design.md 6.7.4）。READ_TOOLS の最後に足す
import { z } from 'zod';
import type { ReadTool } from '../read/tools.ts';
import { jstDateOf } from '../time.ts';
import { KIND_NAMES, KINDS, type Kind } from './kinds.ts';
import { healthSummary } from './summary.ts';
import type { RecordRow } from './write.ts';

// { kind, id, version, 値のある項目 }。共通の列は渡さない
export function toolRecord(kind: Kind, row: RecordRow) {
  const values = Object.fromEntries(
    KINDS[kind].fields
      .filter((f) => row[f.key] !== null && row[f.key] !== undefined && !(Array.isArray(row[f.key]) && (row[f.key] as unknown[]).length === 0))
      .map((f) => [f.key, row[f.key]]),
  );
  return { kind, id: row.id, version: row.version, ...values };
}

const TEXT_TYPES = new Set(['text', 'longtext']);

export const HEALTH_READ_TOOLS: ReadTool[] = [
  {
    name: 'get_health_profile',
    description:
      '健康記録のまとめを子どもごとに返す：いまの病気（治療中・経過観察）、アレルギー、服薬中の薬、既往歴、予防接種、最近の受診（5件）。病気・薬・アレルギーについて答える前に呼ぶ。',
    input: z.object({}),
    progress: '健康記録を確かめています',
    run: async (ctx) => {
      const today = jstDateOf(ctx.now);
      const children = await ctx.sql<{ id: number; name: string }[]>`
        select id, display_name as name from piyolog.children order by id
      `;
      const out = [];
      for (const c of children) {
        const s = await healthSummary(ctx.sql, c.id, today);
        out.push({
          child: c.name,
          current_conditions: s.current.map((r) => toolRecord('condition', r)),
          allergies: s.allergies.map((r) => toolRecord('allergy', r)),
          current_medications: s.medications.map((r) => toolRecord('medication', r)),
          past_conditions: s.past.map((r) => toolRecord('condition', r)),
          vaccinations: s.vaccinations.map((r) => toolRecord('vaccination', r)),
          recent_visits: s.visits.map((r) => toolRecord('visit', r)),
        });
      }
      return { today, children: out };
    },
  },
  {
    name: 'search_health',
    description:
      '健康記録（既往歴・受診・薬・アレルギー・予防接種・メモ）のテキストから、文字列を含む記録を子どもごとに新しい順で最大50件返す。',
    input: z.object({ query: z.string().min(1).max(50).describe('探す文字列') }),
    progress: '健康記録を検索しています',
    run: async (ctx, input: { query: string }) => {
      const pattern = `%${input.query.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
      const children = await ctx.sql<{ id: number; name: string }[]>`
        select id, display_name as name from piyolog.children order by id
      `;
      const out = [];
      for (const c of children) {
        const hits: { at: number; record: ReturnType<typeof toolRecord> }[] = [];
        for (const kind of KIND_NAMES) {
          const def = KINDS[kind];
          const texts = def.fields.filter((f) => TEXT_TYPES.has(f.type)).map((f) => f.key);
          const tags = def.fields.filter((f) => f.type === 'tags').map((f) => f.key);
          const conds = [
            ...texts.map((k) => ctx.sql`${ctx.sql(k)} ilike ${pattern}`),
            ...tags.map((k) => ctx.sql`array_to_string(${ctx.sql(k)}, ' ') ilike ${pattern}`),
          ];
          const where = conds.reduce((a, b) => ctx.sql`${a} or ${b}`);
          const rows = await ctx.sql<{ row: RecordRow }[]>`
            select to_jsonb(t) as row from ${ctx.sql(`health.${def.table}`)} t
            where child_id = ${c.id} and deleted_at is null and (${where})
            order by ${ctx.sql(def.orderBy)} desc nulls last, id desc limit 50
          `;
          for (const { row } of rows) {
            const d = row[def.orderBy] as string | null;
            hits.push({ at: d ? Date.parse(d) : Date.parse(String(row.created_at)), record: toolRecord(kind, row) });
          }
        }
        hits.sort((a, b) => b.at - a.at);
        out.push({ child: c.name, records: hits.slice(0, 50).map((h) => h.record) });
      }
      return { query: input.query, children: out };
    },
  },
];
