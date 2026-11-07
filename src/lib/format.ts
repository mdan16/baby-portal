// 画面の表示の整形（docs/design.md 5.2.2）。時刻は JST で表示する
const MIN = 60_000;
const JST = 9 * 60 * MIN;

export function duration(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  const h = Math.floor(m / 60);
  if (h === 0) return `${m}分`;
  return m % 60 === 0 ? `${h}時間` : `${h}時間${m % 60}分`;
}

export function elapsed(from: Date, now: Date): string {
  const m = Math.floor((now.getTime() - from.getTime()) / MIN);
  if (m < 1) return 'たった今';
  if (m < 24 * 60) return `${duration(m)}前`;
  const d = Math.floor(m / (24 * 60));
  const h = Math.floor((m % (24 * 60)) / 60);
  return h === 0 ? `${d}日前` : `${d}日${h}時間前`;
}

function jstParts(at: Date) {
  const j = new Date(at.getTime() + JST);
  return { y: j.getUTCFullYear(), mo: j.getUTCMonth() + 1, d: j.getUTCDate(), h: j.getUTCHours(), mi: j.getUTCMinutes() };
}

export function jstTime(at: Date): string {
  const p = jstParts(at);
  return `${p.h}:${String(p.mi).padStart(2, '0')}`;
}

// 今日なら時刻だけ、それ以外は「11/4 23:10」
export function jstDateTime(at: Date, now: Date): string {
  const a = jstParts(at);
  const n = jstParts(now);
  const same = a.y === n.y && a.mo === n.mo && a.d === n.d;
  return same ? jstTime(at) : `${a.mo}/${a.d} ${jstTime(at)}`;
}

// 誕生日（YYYY-MM-DD）からの月齢。1歳未満は「◯か月」、以降は「◯歳◯か月」
export function age(birthDate: string, now: Date): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(birthDate);
  if (!m) return null;
  const n = jstParts(now);
  let months = (n.y - Number(m[1])) * 12 + (n.mo - Number(m[2]));
  if (n.d < Number(m[3])) months -= 1;
  if (months < 0) return null;
  const y = Math.floor(months / 12);
  return y === 0 ? `${months}か月` : `${y}歳${months % 12}か月`;
}

export function ml(value: number | null): string {
  return value === null ? '—' : `${Math.round(value)}ml`;
}

export const FEEDING_LABEL: Record<string, string> = {
  BreastFeeding: '授乳',
  Formula: 'ミルク',
  ExpressedBreastMilk: '搾乳',
};
