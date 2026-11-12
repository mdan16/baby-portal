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

// ぴよログの種類の名前（docs/design.md 5.2.4。アプリの語）
export const EVENT_LABEL: Record<string, string> = {
  BreastFeeding: '母乳',
  Formula: 'ミルク',
  ExpressedBreastMilk: '搾母乳',
  Pumping: '搾乳',
  Drink: 'のみもの',
  Temperature: '体温',
  Weight: '体重',
  Height: '身長',
  Head: '頭囲',
  Chest: '胸囲',
  Foot: '足サイズ',
  Poop: 'うんち',
  Pee: 'おしっこ',
  Sleep: '寝る',
  WakeUp: '起きる',
  Bath: 'お風呂',
  Vomiting: '吐く',
  Rash: '発疹',
  Solid: '離乳食',
  Snack: 'おやつ',
  Meal: 'ごはん',
  Cough: 'せき',
  Injury: 'けが',
  Medicine: 'くすり',
  Hospital: '病院',
  Walking: 'さんぽ',
  Vaccine: '予防接種',
  Milestone: 'できた',
  Other: 'その他',
  Memo: 'メモ',
};

export function eventLabel(type: string): string {
  const custom = /^Custom(\d+)$/.exec(type);
  if (custom) return `カスタム${custom[1]}`;
  return EVENT_LABEL[type] ?? type;
}

export type EventValues = {
  type: string;
  valueNum: number | null;
  valueUnit: string | null;
  leftSec: number | null;
  rightSec: number | null;
  lastSide: string | null;
  footLeftCm: number | null;
  footRightCm: number | null;
  poopAmount: string | null;
  poopHardness: string | null;
  poopColor: string | null;
};

const POOP_WORDS: Record<string, string> = {
  minimum: 'ちょこっと',
  small: '少なめ',
  large: '多め',
  diarrhea: '下痢',
  soft: 'やわらかめ',
  hard: 'かため',
  white: '白',
  yellow: '黄',
  orange: '橙',
  brown: '茶',
  green: '緑',
  red: '赤',
  black: '黒',
};
const UNIT: Record<string, string> = { celsius: '°C', kg: 'kg', cm: 'cm', ml: 'ml' };

function seconds(sec: number): string {
  const m = Math.floor(sec / 60);
  return sec % 60 === 0 ? `${m}分` : `${m}分${sec % 60}秒`;
}

// 値の1行。未入力（NULL）は出さない
export function eventValue(e: EventValues): string | null {
  switch (e.type) {
    case 'Formula':
    case 'ExpressedBreastMilk':
    case 'Pumping':
    case 'Drink':
      return e.valueNum === null ? null : `${e.valueNum}ml`;
    case 'Temperature':
    case 'Weight':
    case 'Height':
    case 'Head':
    case 'Chest':
      return e.valueNum === null ? null : `${e.valueNum}${UNIT[e.valueUnit ?? ''] ?? e.valueUnit ?? ''}`;
    case 'BreastFeeding': {
      const left = e.leftSec === null ? null : `左 ${seconds(e.leftSec)}`;
      const right = e.rightSec === null ? null : `右 ${seconds(e.rightSec)}`;
      if (left && right) {
        if (e.lastSide === 'right') return `${left} → ${right}`;
        if (e.lastSide === 'left') return `${right} → ${left}`;
        return `${left} / ${right}`;
      }
      return left ?? right;
    }
    case 'Foot': {
      const parts = [
        e.footLeftCm === null ? null : `左 ${e.footLeftCm}cm`,
        e.footRightCm === null ? null : `右 ${e.footRightCm}cm`,
      ].filter((x) => x !== null);
      return parts.length === 0 ? null : parts.join(' / ');
    }
    case 'Poop': {
      const parts = [e.poopAmount, e.poopHardness, e.poopColor]
        .filter((x) => x !== null)
        .map((x) => (x === 'normal' ? 'ふつう' : (POOP_WORDS[x] ?? x)));
      return parts.length === 0 ? null : parts.join('/');
    }
    default:
      return null;
  }
}

// 「11/12(木)」
export function dayLabel(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()}(${'日月火水木金土'[d.getUTCDay()]})`;
}

// 「2026/11/12 9:30」
export function jstStamp(at: Date): string {
  const p = jstParts(at);
  return `${p.y}/${p.mo}/${p.d} ${jstTime(at)}`;
}

// タイムラインの分類（docs/design.md 5.2.5）。other は上に無いぴよログの type、health は健康記録
export const TIMELINE_KINDS = [
  { key: 'feeding', label: '授乳・ミルク', types: ['BreastFeeding', 'Formula', 'ExpressedBreastMilk', 'Pumping'] },
  { key: 'meal', label: '食事', types: ['Solid', 'Snack', 'Meal', 'Drink'] },
  { key: 'sleep', label: '睡眠', types: ['Sleep', 'WakeUp'] },
  { key: 'diaper', label: 'おむつ', types: ['Pee', 'Poop'] },
  {
    key: 'body',
    label: '体調',
    types: ['Temperature', 'Vomiting', 'Rash', 'Cough', 'Injury', 'Medicine', 'Hospital', 'Vaccine'],
  },
  { key: 'growth', label: '成長', types: ['Weight', 'Height', 'Head', 'Chest', 'Foot'] },
  { key: 'other', label: 'その他', types: [] },
  { key: 'health', label: '健康記録', types: [] },
] as const;

export type TimelineKind = (typeof TIMELINE_KINDS)[number]['key'];

export function isTimelineKind(v: string): v is TimelineKind {
  return TIMELINE_KINDS.some((k) => k.key === v);
}

export function timelineKindOf(type: string): TimelineKind {
  return TIMELINE_KINDS.find((k) => (k.types as readonly string[]).includes(type))?.key ?? 'other';
}

// 母乳の左右の時間（秒）。「左5分・右4分」。どちらも無ければ null
export function breastSides(leftSec: number | null, rightSec: number | null): string | null {
  const parts = [
    leftSec === null ? null : `左${duration(leftSec / 60)}`,
    rightSec === null ? null : `右${duration(rightSec / 60)}`,
  ].filter(Boolean);
  return parts.length === 0 ? null : parts.join('・');
}
