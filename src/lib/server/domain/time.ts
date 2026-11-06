// JST の日付と時刻（ツールの入出力はすべて JST。docs/design.md 6.0.2）
const JST_MS = 9 * 3_600_000;
const DAY_MS = 86_400_000;

// 例 2026-11-06T09:30+09:00
export function jstIso(at: Date): string {
  return new Date(at.getTime() + JST_MS).toISOString().slice(0, 16) + '+09:00';
}

export function jstDateOf(at: Date): string {
  return new Date(at.getTime() + JST_MS).toISOString().slice(0, 10);
}

// JST の日付の 0 時（UTC の Date）
export function jstStartOf(date: string): Date {
  return new Date(`${date}T00:00:00+09:00`);
}

export function addDays(date: string, days: number): string {
  return jstDateOf(new Date(jstStartOf(date).getTime() + days * DAY_MS));
}

export function daysBetween(from: string, to: string): number {
  return Math.round((jstStartOf(to).getTime() - jstStartOf(from).getTime()) / DAY_MS);
}
