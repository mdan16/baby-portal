import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { CliError, piyologImport } from '../src/cli/commands.ts';
import { parseTextExport, type TextExport } from '../src/lib/server/piyolog/text-export.ts';
import { createTempDb, type TempDb } from './helpers/db.ts';

const fixture = (name: string) => readFileSync(new URL(`./fixtures/text-export/${name}`, import.meta.url), 'utf8');
// 実物と同じく、ファイルの末尾に改行が無い。つなぐと区切りと次の見出しが1行になる
const both = fixture('2026-10.txt') + fixture('2026-11.txt');

function parsed(text = both): TextExport {
  const r = parseTextExport(text);
  if (!r.ok) throw new Error(`${r.line}: ${r.message}`);
  return r.export;
}

function at(e: TextExport, id: string) {
  const found = e.events.find((x) => x.eventId === id);
  if (!found) throw new Error(`no ${id}`);
  return found;
}

describe('parseTextExport', () => {
  test('日・件数・日記の行数。つないだファイルも読める', () => {
    const e = parsed();
    expect(e.days).toEqual(['2026-10-30', '2026-10-31', '2026-11-01']);
    expect(e.events).toHaveLength(31);
    expect(e.diaryLines).toBe(2);
  });

  test('日時は JST、event_id は日時・type・同じ分の中の順番', () => {
    const e = parsed();
    const pee = e.events.filter((x) => x.type === 'Pee' && x.eventId.startsWith('text:2026-11-01T00:15'));
    expect(pee.map((x) => x.eventId)).toEqual(['text:2026-11-01T00:15:Pee:1', 'text:2026-11-01T00:15:Pee:2']);
    expect(pee[0]!.occurredAt.toISOString()).toBe('2026-10-31T15:15:00.000Z');
    expect(new Set(e.events.map((x) => x.eventId)).size).toBe(e.events.length);
  });

  test('母乳：分を秒にし、矢印で最後の側を決める。0分は省略', () => {
    const e = parsed();
    const b = (hhmm: string) => at(e, `text:2026-10-31T${hhmm}:BreastFeeding:1`);
    expect([b('00:10').leftSec, b('00:10').rightSec, b('00:10').lastSide]).toEqual([300, 360, 'right']);
    expect([b('00:20').leftSec, b('00:20').rightSec, b('00:20').lastSide]).toEqual([420, null, 'left']);
    expect([b('00:30').leftSec, b('00:30').rightSec, b('00:30').lastSide]).toEqual([180, 240, null]);
    expect([b('00:40').leftSec, b('00:40').rightSec]).toEqual([null, 120]);
    expect([b('00:50').leftSec, b('00:50').rightSec]).toEqual([null, null]);
    expect(b('00:20').raw).toEqual({
      event_id: 'text:2026-10-31T00:20:BreastFeeding:1',
      datetime: '2026-10-30T15:20:00.000Z',
      type: 'BreastFeeding',
      leftTime: 420,
      last: 'left',
    });
  });

  test('量と単位。0ml は省略', () => {
    const e = parsed();
    const v = (id: string) => [at(e, id).valueNum, at(e, id).valueUnit];
    expect(v('text:2026-10-31T01:00:Formula:1')).toEqual([80, 'ml']);
    expect(v('text:2026-10-31T01:05:Formula:1')).toEqual([null, null]);
    expect(v('text:2026-10-31T01:10:ExpressedBreastMilk:1')).toEqual([40, 'ml']);
    expect(v('text:2026-10-31T02:00:Temperature:1')).toEqual([37.2, 'celsius']);
    expect(v('text:2026-10-31T02:30:Weight:1')).toEqual([3.12, 'kg']);
    expect(v('text:2026-10-31T02:30:Height:1')).toEqual([50.5, 'cm']);
    expect(v('text:2026-10-31T02:30:Head:1')).toEqual([34, 'cm']);
    expect(v('text:2026-10-31T02:30:Chest:1')).toEqual([33, 'cm']);
  });

  test('うんち：量 → 硬さ → 色。括弧の「ふつう」は硬さ', () => {
    const e = parsed();
    const p = (id: string) => [at(e, id).poopAmount, at(e, id).poopHardness, at(e, id).poopColor];
    expect(p('text:2026-10-31T03:00:Poop:1')).toEqual([null, null, null]);
    expect(p('text:2026-10-31T03:00:Poop:2')).toEqual(['large', 'soft', 'orange']);
    expect(p('text:2026-10-31T03:00:Poop:3')).toEqual(['normal', 'normal', null]);
    expect(p('text:2026-10-31T03:05:Poop:1')).toEqual(['large', 'normal', null]);
    expect(p('text:2026-10-31T03:10:Poop:1')).toEqual(['minimum', null, null]);
    expect(p('text:2026-10-31T03:15:Poop:1')).toEqual([null, null, 'orange']);
  });

  test('その他の type と、寝る・起きるの括弧', () => {
    const e = parsed();
    expect(at(e, 'text:2026-10-31T00:00:WakeUp:1').raw).toEqual({
      event_id: 'text:2026-10-31T00:00:WakeUp:1',
      datetime: '2026-10-30T15:00:00.000Z',
      type: 'WakeUp',
    });
    for (const id of ['T04:00:Sleep', 'T05:30:WakeUp', 'T18:00:Bath', 'T19:00:Custom1', 'T20:00:Vomiting', 'T03:20:Pee']) {
      expect(at(e, `text:2026-10-31${id}:1`)).toBeTruthy();
    }
  });

  test('メモ：同じ行と、続く行（空行を含む）。日記と合計は入らない', () => {
    const e = parsed();
    expect(at(e, 'text:2026-10-31T01:00:Formula:1').memo).toBe('よく飲んだ');
    expect(at(e, 'text:2026-10-31T02:00:Temperature:1').memo).toBe('熱が高め\n服を薄くした\n\n背中を拭いた');
    expect(at(e, 'text:2026-10-31T19:00:Custom1:1').memo).toBe('ビタミン');
    expect(at(e, 'text:2026-10-31T23:50:Sleep:1').memo).toBeNull();
    expect(e.events.some((x) => x.memo?.includes('日記') || x.memo?.includes('合計'))).toBe(false);
  });

  test('読めない項目・値、子どもの名前の違いは、行番号を付けてエラー。メモは出さない', () => {
    const day = (rows: string[], name = 'たろう') => ['2026/10/31(土)', `${name} (0か月1日)`, '', ...rows].join('\n');
    expect(parseTextExport(day(['01:00   足サイズ 12.0cm   ひみつ']))).toEqual({ ok: false, line: 4, message: '読めない項目です：足サイズ' });
    for (const row of ['01:00   ミルク 80', '01:00   母乳 左 5分 →', '01:00   うんち (大量)', '01:00   うんち (橙/多め)', '01:00   おしっこ たくさん']) {
      expect(parseTextExport(day([row])).ok).toBe(false);
    }
    const twoChildren = day(['01:00   おしっこ   ']) + '\n----------\n' + day(['01:00   おしっこ   '], 'はなこ');
    expect(parseTextExport(twoChildren)).toMatchObject({ ok: false, message: '子どもの名前が日によって違います' });
    expect(parseTextExport('ミルク 80ml')).toMatchObject({ ok: false, line: 1 });
  });
});

describe('piyolog import', () => {
  let db: TempDb;
  const now = new Date('2026-11-12T00:00:00Z');
  const count = async (where = db.sql`true`) =>
    Number((await db.sql`select count(*) from piyolog.events where deleted_at is null and ${where}`)[0]!.count);

  beforeAll(async () => {
    db = await createTempDb();
    await db.sql`insert into piyolog.children (slug, display_name) values ('first', 'テスト')`;
  });
  afterAll(async () => {
    await db.drop();
  });
  beforeEach(async () => {
    await db.sql`truncate piyolog.events, piyolog.feed_fetches`;
  });

  test('取得が無ければ全部を入れる。2回目は変化なし', async () => {
    const first = await piyologImport(db.sql, { child: 'first', text: both }, now);
    expect(first).toMatchObject({ records: 31, inserted: 31, changed: 0, deleted: 0, filled: 0, inFeed: 0, afterFeedRange: 0, diaryLines: 2, feedFrom: null, feedTo: null });
    expect(first.byType.Poop).toBe(6);
    expect(await piyologImport(db.sql, { child: 'first', text: both }, now)).toMatchObject({ inserted: 0, changed: 0, deleted: 0 });
    const [row] = await db.sql`select type, left_sec, right_sec, last_side, raw->>'event_id' as id, first_seen_at from piyolog.events
      where event_id = 'text:2026-10-31T00:10:BreastFeeding:1'`;
    expect(row).toMatchObject({ type: 'BreastFeeding', left_sec: 300, right_sec: 360, last_side: 'right', first_seen_at: now });
  });

  test('取得の始まりより前は全部、補う範囲はフィードに無いものだけ、今のフィードの範囲は入れない', async () => {
    const feedFrom = new Date('2026-10-30T18:00:00Z'); // 2026-10-31 03:00 JST
    const feedTo = new Date('2026-10-31T15:00:00Z'); // 2026-11-01 00:00 JST
    await db.sql`insert into piyolog.feed_fetches (child_id, started_at, finished_at, http_status, error_code, range_from)
      values (1, ${now}, ${now}, 200, null, ${feedTo}), (1, ${now}, ${now}, 200, null, ${feedFrom}),
             (1, ${now}, ${now}, 404, 'feed_unavailable', '2026-10-01T00:00:00Z')`;
    const feedRow = (id: string, type: string, jst: string, deleted = false) => db.sql`
      insert into piyolog.events (child_id, event_id, type, occurred_at, raw, first_seen_at, last_seen_at, deleted_at)
      values (1, ${id}, ${type}, ${jst + '+09:00'}, '{}', ${now}, ${now}, ${deleted ? now : null})`;
    await feedRow('feed-poop', 'Poop', '2026-10-31T03:00'); // テキストは同じ分に3件 → 2件目・3件目を入れる
    await feedRow('feed-sleep', 'Sleep', '2026-10-31T04:00'); // テキストも1件 → 入れない
    await feedRow('feed-bath', 'Bath', '2026-10-31T18:00', true); // 論理削除済みは数えない → 入れる
    await feedRow('feed-pee', 'Pee', '2026-10-31T03:21'); // テキストに無い分 → そのまま
    await feedRow('feed-now', 'Pee', '2026-11-01T00:15'); // 今のフィードの範囲

    const r = await piyologImport(db.sql, { child: 'first', text: both }, now);
    expect(r).toMatchObject({ records: 25, inserted: 25, filled: 11, inFeed: 2, afterFeedRange: 4, deleted: 0, feedFrom, feedTo });
    const ids = (await db.sql`select event_id from piyolog.events where deleted_at is null and occurred_at >= ${feedFrom}`).map(
      (x) => x.event_id as string,
    );
    expect(ids).toEqual(expect.arrayContaining(['text:2026-10-31T03:00:Poop:2', 'text:2026-10-31T03:00:Poop:3', 'text:2026-10-31T18:00:Bath:1']));
    expect(ids).not.toContain('text:2026-10-31T03:00:Poop:1');
    expect(ids).not.toContain('text:2026-10-31T04:00:Sleep:1');
    expect(ids.filter((x) => x.startsWith('feed-'))).toHaveLength(4);
    expect(await count(db.sql`occurred_at >= ${feedTo} and event_id like 'text:%'`)).toBe(0);
    expect(await piyologImport(db.sql, { child: 'first', text: both }, now)).toMatchObject({ inserted: 0, changed: 0, deleted: 0, filled: 11 });
  });

  test('出し直しで変わった記録は更新し、消えた記録は論理削除。入力に無い日は残す', async () => {
    await piyologImport(db.sql, { child: 'first', text: both }, now);
    const edited = fixture('2026-10.txt')
      .replace('01:00   ミルク 80ml   よく飲んだ', '01:00   ミルク 90ml   よく飲んだ')
      .replace('20:00   吐く   \n', '');
    const later = new Date('2026-11-13T00:00:00Z');
    expect(await piyologImport(db.sql, { child: 'first', text: edited }, later)).toMatchObject({ inserted: 0, changed: 1, deleted: 1 });
    const [milk] = await db.sql`select value_num::float as v, content_changed_at from piyolog.events where event_id = 'text:2026-10-31T01:00:Formula:1'`;
    expect(milk).toEqual({ v: 90, content_changed_at: later });
    expect(await count(db.sql`type = 'Vomiting'`)).toBe(0);
    expect(await count(db.sql`event_id like 'text:2026-11-01%'`)).toBe(4);
    // 戻すと復活
    expect(await piyologImport(db.sql, { child: 'first', text: both }, later)).toMatchObject({ restored: 1, changed: 1 });
  });

  test('--dry-run は件数だけ返し、DB を変えない', async () => {
    expect(await piyologImport(db.sql, { child: 'first', text: both, dryRun: true }, now)).toMatchObject({ inserted: 31 });
    expect(await count()).toBe(0);
  });

  test('引数・入力の誤りは CliError で、DB を変えない', async () => {
    await expect(piyologImport(db.sql, { text: both })).rejects.toThrow('--child');
    await expect(piyologImport(db.sql, { child: 'nobody', text: both })).rejects.toThrow('登録されていません');
    await expect(piyologImport(db.sql, { child: 'first', text: '' })).rejects.toThrow('記録がありません');
    await expect(piyologImport(db.sql, { child: 'first', text: both.replace('お風呂', '散髪') })).rejects.toThrow(CliError);
    expect(await count()).toBe(0);
  });
});
