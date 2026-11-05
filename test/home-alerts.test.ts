import { describe, expect, test } from 'vitest';
import { alertsFor, alertsForBackup, jstDate, sortAlerts, type FeedStatus } from '../src/lib/server/domain/read/alerts.ts';

const child = { id: 1, displayName: 'はな' };
const now = new Date('2026-11-05T03:00:00Z'); // JST 12:00
const ok: FeedStatus = {
  lastSuccessAt: new Date(now.getTime() - 2 * 60_000),
  lastErrorCode: null,
  consecutiveFailures: 0,
  urlIssuedAt: '2026-11-05',
  expiresOn: '2027-02-03',
};
const codes = (f: FeedStatus | null, at = now) => alertsFor(f, child, at).map((a) => [a.level, a.code]);
const minutesAgo = (m: number) => new Date(now.getTime() - m * 60_000);
// 指定した時刻の直前に取得できている状態
const freshAt = (at: Date): FeedStatus => ({ ...ok, lastSuccessAt: new Date(at.getTime() - 60_000) });

describe('alertsFor', () => {
  test('正常なら何も出ない', () => {
    expect(codes(ok)).toEqual([]);
  });

  test('一度も取得できていない', () => {
    expect(codes(null)).toEqual([['warn', 'feed_never']]);
    expect(codes({ ...ok, lastSuccessAt: null })).toEqual([['warn', 'feed_never']]);
  });

  test('止まっている時間：29分は出ない、30分で注意、6時間で警告', () => {
    expect(codes({ ...ok, lastSuccessAt: minutesAgo(29) })).toEqual([]);
    expect(codes({ ...ok, lastSuccessAt: minutesAgo(30) })).toEqual([['caution', 'feed_stale_30m']]);
    expect(codes({ ...ok, lastSuccessAt: minutesAgo(359) })).toEqual([['caution', 'feed_stale_30m']]);
    const [a] = alertsFor({ ...ok, lastSuccessAt: minutesAgo(7 * 60) }, child, now);
    expect([a!.level, a!.code]).toEqual(['warn', 'feed_stale_6h']);
    expect(a!.message).toBe('はな：ぴよログの取得が7時間止まっています。24時間を過ぎるとデータが欠けます');
  });

  test('feed_unavailable は3回連続から', () => {
    expect(codes({ ...ok, lastErrorCode: 'feed_unavailable', consecutiveFailures: 2 })).toEqual([]);
    expect(codes({ ...ok, lastErrorCode: 'feed_unavailable', consecutiveFailures: 3 })).toEqual([['warn', 'feed_unavailable']]);
  });

  test('形式の変化', () => {
    for (const code of ['schema_mismatch', 'parse_error', 'feed_response_too_large']) {
      expect(codes({ ...ok, lastErrorCode: code, consecutiveFailures: 1 })).toEqual([['warn', 'feed_format']]);
    }
    expect(codes({ ...ok, lastErrorCode: 'server_error', consecutiveFailures: 1 })).toEqual([]);
  });

  test('URL の失効：11日前は出ない、10日前から注意、当日から警告', () => {
    const at = (jst: string) => new Date(`${jst}T12:00:00+09:00`);
    expect(codes(freshAt(at('2027-01-23')), at('2027-01-23'))).toEqual([]);
    const [a] = alertsFor(freshAt(at('2027-01-24')), child, at('2027-01-24'));
    expect([a!.level, a!.code, a!.days]).toEqual(['caution', 'url_expiring', 10]);
    expect(codes(freshAt(at('2027-02-02')), at('2027-02-02'))).toEqual([['caution', 'url_expiring']]);
    expect(codes(freshAt(at('2027-02-03')), at('2027-02-03'))).toEqual([['warn', 'url_expired']]);
  });

  test('失効日の判定は JST の日付で行う（UTC では前日でも JST で当日なら当日）', () => {
    expect(jstDate(new Date('2027-02-02T15:30:00Z'))).toBe('2027-02-03');
    const at = new Date('2027-02-02T15:30:00Z');
    expect(codes(freshAt(at), at)).toEqual([['warn', 'url_expired']]);
  });

  test('並びは警告が先', () => {
    const a = alertsFor({ ...ok, lastSuccessAt: minutesAgo(40) }, child, now);
    const b = alertsFor(null, { id: 2, displayName: 'そら' }, now);
    expect(sortAlerts([...a, ...b]).map((x) => x.code)).toEqual(['feed_never', 'feed_stale_30m']);
  });
});

describe('alertsForBackup', () => {
  const hoursAgo = (h: number) => new Date(now.getTime() - h * 3600_000);
  const codes = (s: Parameters<typeof alertsForBackup>[0]) => alertsForBackup(s, now).map((a) => [a.level, a.code, a.childId]);

  test('一度も取れていない・失敗・36時間以上', () => {
    expect(codes(null)).toEqual([['caution', 'backup_never', null]]);
    expect(codes({ ok: false, at: hoursAgo(1) })).toEqual([['warn', 'backup_failed', null]]);
    expect(codes({ ok: true, at: hoursAgo(35) })).toEqual([]);
    expect(codes({ ok: true, at: hoursAgo(36) })).toEqual([['warn', 'backup_stale', null]]);
  });
});
