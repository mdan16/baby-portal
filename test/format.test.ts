import { describe, expect, test } from 'vitest';
import { age, breastSides, dayLabel, duration, elapsed, eventLabel, eventValue, jstDateTime, jstTime, ml, timelineKindOf, type EventValues } from '../src/lib/format.ts';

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

  test('母乳の左右', () => {
    expect(breastSides(300, 240)).toBe('左5分・右4分');
    expect(breastSides(null, 90)).toBe('右2分');
    expect(breastSides(null, null)).toBeNull();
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

  test('ぴよログの種類の名前', () => {
    expect(eventLabel('Formula')).toBe('ミルク');
    expect(eventLabel('Foot')).toBe('足サイズ');
    expect(eventLabel('Custom3')).toBe('カスタム3');
    expect(eventLabel('NewType')).toBe('NewType');
  });

  test('値の1行', () => {
    const e = (v: Partial<EventValues> & { type: string }): EventValues => ({
      valueNum: null,
      valueUnit: null,
      leftSec: null,
      rightSec: null,
      lastSide: null,
      footLeftCm: null,
      footRightCm: null,
      poopAmount: null,
      poopHardness: null,
      poopColor: null,
      ...v,
    });
    expect(eventValue(e({ type: 'Formula', valueNum: 120, valueUnit: 'ml' }))).toBe('120ml');
    expect(eventValue(e({ type: 'Drink', valueNum: 50 }))).toBe('50ml');
    expect(eventValue(e({ type: 'Formula' }))).toBeNull();
    expect(eventValue(e({ type: 'BreastFeeding', leftSec: 300, rightSec: 360, lastSide: 'right' }))).toBe('左 5分 → 右 6分');
    expect(eventValue(e({ type: 'BreastFeeding', leftSec: 300, rightSec: 360, lastSide: 'left' }))).toBe('右 6分 → 左 5分');
    expect(eventValue(e({ type: 'BreastFeeding', leftSec: 300, rightSec: 360 }))).toBe('左 5分 / 右 6分');
    expect(eventValue(e({ type: 'BreastFeeding', rightSec: 330 }))).toBe('右 5分30秒');
    expect(eventValue(e({ type: 'BreastFeeding' }))).toBeNull();
    expect(eventValue(e({ type: 'Temperature', valueNum: 36.8, valueUnit: 'celsius' }))).toBe('36.8°C');
    expect(eventValue(e({ type: 'Weight', valueNum: 3.2, valueUnit: 'kg' }))).toBe('3.2kg');
    expect(eventValue(e({ type: 'Height', valueNum: 50, valueUnit: 'cm' }))).toBe('50cm');
    expect(eventValue(e({ type: 'Foot', footLeftCm: 7.5, footRightCm: 7.6 }))).toBe('左 7.5cm / 右 7.6cm');
    expect(eventValue(e({ type: 'Poop', poopAmount: 'large', poopHardness: 'soft', poopColor: 'orange' }))).toBe('多め/やわらかめ/橙');
    expect(eventValue(e({ type: 'Poop', poopHardness: 'normal' }))).toBe('ふつう');
    expect(eventValue(e({ type: 'Poop' }))).toBeNull();
    expect(eventValue(e({ type: 'Pee' }))).toBeNull();
  });

  test('日付と曜日', () => {
    expect(dayLabel('2026-11-12')).toBe('11/12(木)');
    expect(dayLabel('2026-11-01')).toBe('11/1(日)');
  });

  test('タイムラインの分類', () => {
    expect(timelineKindOf('Formula')).toBe('feeding');
    expect(timelineKindOf('WakeUp')).toBe('sleep');
    expect(timelineKindOf('Vaccine')).toBe('body');
    expect(timelineKindOf('Foot')).toBe('growth');
    expect(timelineKindOf('Bath')).toBe('other');
    expect(timelineKindOf('Custom2')).toBe('other');
    expect(timelineKindOf('NewType')).toBe('other');
  });
});
