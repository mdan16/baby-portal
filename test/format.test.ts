import { describe, expect, test } from 'vitest';
import { age, duration, elapsed, jstDateTime, jstTime, ml } from '../src/lib/format.ts';

const now = new Date('2026-11-05T03:00:00Z'); // JST 12:00
const ago = (m: number) => new Date(now.getTime() - m * 60_000);

describe('format', () => {
  test('duration', () => {
    expect(duration(0)).toBe('0分');
    expect(duration(45)).toBe('45分');
    expect(duration(60)).toBe('1時間');
    expect(duration(130)).toBe('2時間10分');
  });

  test('elapsed', () => {
    expect(elapsed(ago(0.5), now)).toBe('たった今');
    expect(elapsed(ago(5), now)).toBe('5分前');
    expect(elapsed(ago(83), now)).toBe('1時間23分前');
    expect(elapsed(ago(24 * 60), now)).toBe('1日前');
    expect(elapsed(ago(27 * 60 + 10), now)).toBe('1日3時間前');
  });

  test('JST の時刻', () => {
    expect(jstTime(new Date('2026-11-04T15:05:00Z'))).toBe('0:05');
    expect(jstDateTime(new Date('2026-11-05T02:30:00Z'), now)).toBe('11:30');
    expect(jstDateTime(new Date('2026-11-04T14:59:00Z'), now)).toBe('11/4 23:59');
  });

  test('月齢', () => {
    expect(age('2026-09-01', now)).toBe('2か月');
    expect(age('2026-09-06', now)).toBe('1か月'); // まだ誕生日の日付に達していない
    expect(age('2025-10-05', now)).toBe('1歳1か月');
    expect(age('2027-01-01', now)).toBeNull();
    expect(age('x', now)).toBeNull();
  });

  test('ml', () => {
    expect(ml(null)).toBe('—');
    expect(ml(120)).toBe('120ml');
    expect(ml(99.6)).toBe('100ml');
  });
});
