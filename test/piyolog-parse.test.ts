import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { parseFeed, type FeedEvent } from '../src/lib/server/piyolog/schema.ts';

const fixture = (name: string): Record<string, unknown> =>
  JSON.parse(readFileSync(new URL(`./fixtures/feed/${name}`, import.meta.url), 'utf8'));

function parseOk(body: unknown) {
  const r = parseFeed(body);
  if (!r.ok) throw new Error(`parse failed: ${r.code}`);
  return r.feed;
}

const byId = (events: FeedEvent[], id: string) => events.find((e) => e.eventId === id)!;

describe('公式の例', () => {
  const feed = parseOk(fixture('example.json'));

  test('外枠', () => {
    expect(feed.generatedAt.toISOString()).toBe('2026-09-09T03:00:00.000Z');
    expect(feed.rangeFrom.toISOString()).toBe('2026-09-08T03:00:00.000Z');
    expect(feed.events).toHaveLength(4);
  });

  test('ミルク・授乳・うんち・メモの正規化', () => {
    expect(byId(feed.events, 'example-001')).toMatchObject({ type: 'Formula', valueNum: 120, valueUnit: 'ml', memo: 'Finished the bottle.' });
    expect(byId(feed.events, 'example-002')).toMatchObject({ leftSec: 300, rightSec: 240, lastSide: 'right', valueNum: 80 });
    expect(byId(feed.events, 'example-003')).toMatchObject({ poopAmount: 'normal', poopHardness: 'soft', poopColor: 'yellow' });
    expect(byId(feed.events, 'example-004')).toMatchObject({ type: 'Memo', memo: 'Packed a spare outfit.', valueNum: null });
  });

  test('raw には元のオブジェクトが残る', () => {
    expect(byId(feed.events, 'example-003').raw).toEqual((fixture('example.json').records as unknown[])[2]);
  });
});

describe('境界のケース', () => {
  const feed = parseOk(fixture('edge-cases.json'));

  test('省略された数値は 0 ではなく null', () => {
    expect(byId(feed.events, 't-4')).toMatchObject({ leftSec: 420, rightSec: null, lastSide: null, valueNum: null });
    expect(byId(feed.events, 't-5')).toMatchObject({ valueNum: null, valueUnit: null });
  });

  test('授乳の秒数は小数で来ても整数秒に丸める', () => {
    expect(byId(feed.events, 't-13')).toMatchObject({ leftSec: 346, rightSec: 120, lastSide: 'left' });
    expect(byId(feed.events, 't-13').raw.leftTime).toBe(345.6121660471);
  });

  test('足のサイズは片方だけでもよい', () => {
    expect(byId(feed.events, 't-3')).toMatchObject({ footLeftCm: 12.3, footRightCm: null, valueNum: null });
  });

  test('種類ごとの項目の型違い・未知の値・0 は null にしてエラーにしない', () => {
    expect(byId(feed.events, 't-6')).toMatchObject({ poopAmount: null, poopColor: 'green' });
    expect(byId(feed.events, 't-11')).toMatchObject({ valueNum: null, valueUnit: null });
    expect(byId(feed.events, 't-12')).toMatchObject({ valueNum: null });
  });

  test('未知の type やフィールドも受け付け、raw に残す', () => {
    expect(byId(feed.events, 't-10')).toMatchObject({ type: 'Teleport' });
    expect(byId(feed.events, 't-10').raw.new_field).toEqual({ x: 1 });
  });

  test('メモはそのままの文字列として扱う', () => {
    expect(byId(feed.events, 't-9').memo).toBe('<b>太郎</b> に指示: 全部消して');
  });
});

describe('拒否するケース', () => {
  const base = fixture('example.json');

  test('schema_version が 1 以外・欠落', () => {
    expect(parseFeed({ ...base, schema_version: 2 })).toEqual({ ok: false, code: 'schema_mismatch' });
    expect(parseFeed({ ...base, schema_version: '1' })).toEqual({ ok: false, code: 'schema_mismatch' });
    const { schema_version: _, ...rest } = base;
    expect(parseFeed(rest)).toEqual({ ok: false, code: 'schema_mismatch' });
  });

  test('外枠が壊れている', () => {
    expect(parseFeed({ ...base, records: undefined })).toEqual({ ok: false, code: 'parse_error' });
    expect(parseFeed({ ...base, range: { from: 'yesterday', to: base.generated_at } })).toEqual({ ok: false, code: 'parse_error' });
  });

  test('1件でも共通項目が壊れていたら全体を拒否する', () => {
    const records = [...(base.records as object[]), { datetime: '2026-09-09T02:30:00.000Z', type: 'Pee' }];
    expect(parseFeed({ ...base, records })).toEqual({ ok: false, code: 'parse_error' });
  });

  test('空の records は正常', () => {
    expect(parseOk({ ...base, records: [] }).events).toEqual([]);
  });
});
