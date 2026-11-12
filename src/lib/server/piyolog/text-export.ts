// アプリの「テキストで出力」を、フィードと同じ形のレコードにする（docs/design.md 4.2.3）
import { normalizeRecord, type FeedEvent } from './schema.ts';

export type TextExport = {
  events: FeedEvent[];
  days: string[]; // 入力に含まれる JST の日付（YYYY-MM-DD）
  diaryLines: number;
};

export type TextExportResult = { ok: true; export: TextExport } | { ok: false; line: number; message: string };

const DAY = /^(\d{4})\/(\d{1,2})\/(\d{1,2})\(.\)$/;
const RECORD = /^([01]\d|2[0-3]):([0-5]\d) {3}(.*)$/;
const SUMMARY = /^\S+合計/;

const SIMPLE: Record<string, string> = {
  寝る: 'Sleep',
  起きる: 'WakeUp',
  おしっこ: 'Pee',
  お風呂: 'Bath',
  吐く: 'Vomiting',
  発疹: 'Rash',
  離乳食: 'Solid',
  おやつ: 'Snack',
  ごはん: 'Meal',
  せき: 'Cough',
  けが: 'Injury',
  くすり: 'Medicine',
  病院: 'Hospital',
  さんぽ: 'Walking',
  予防接種: 'Vaccine',
  できた: 'Milestone',
  その他: 'Other',
  メモ: 'Memo',
};

const MEASURE: Record<string, { type: string; suffix: string; unit: string }> = {
  ミルク: { type: 'Formula', suffix: 'ml', unit: 'ml' },
  搾母乳: { type: 'ExpressedBreastMilk', suffix: 'ml', unit: 'ml' },
  搾乳: { type: 'Pumping', suffix: 'ml', unit: 'ml' },
  のみもの: { type: 'Drink', suffix: 'ml', unit: 'ml' },
  体温: { type: 'Temperature', suffix: '°C', unit: 'celsius' },
  体重: { type: 'Weight', suffix: 'kg', unit: 'kg' },
  身長: { type: 'Height', suffix: 'cm', unit: 'cm' },
  頭囲: { type: 'Head', suffix: 'cm', unit: 'cm' },
  胸囲: { type: 'Chest', suffix: 'cm', unit: 'cm' },
};

// 量 → 硬さ → 色の順に当てはめる
const POOP_SLOTS: { key: 'amount' | 'hardness' | 'color'; words: Record<string, string> }[] = [
  { key: 'amount', words: { ちょこっと: 'minimum', ちょっと: 'minimum', 少なめ: 'small', ふつう: 'normal', 多め: 'large' } },
  { key: 'hardness', words: { 下痢: 'diarrhea', やわらかめ: 'soft', ふつう: 'normal', かため: 'hard' } },
  { key: 'color', words: { 白: 'white', 黄: 'yellow', 橙: 'orange', 茶: 'brown', 緑: 'green', 赤: 'red', 黒: 'black' } },
];

type Parsed = { type: string; fields: Record<string, unknown> };

function measure(label: string, rest: string): Parsed | null {
  const m = MEASURE[label]!;
  if (!rest.endsWith(m.suffix)) return null;
  const n = Number(rest.slice(0, -m.suffix.length));
  if (!Number.isFinite(n) || rest.length === m.suffix.length) return null;
  // フィードと同じく、0 以下は省略する
  return { type: m.type, fields: n > 0 ? { value: { value: n, unit: m.unit } } : {} };
}

function breast(rest: string): Parsed | null {
  if (rest === '母乳') return { type: 'BreastFeeding', fields: {} };
  // 「左 A分 → 右 B分」（左から）、「左 A分 ← 右 B分」（右から）、「左 A分 / 右 B分」（順序なし）、片側だけ
  const m = rest.match(/^(?:左 (\d+)分)?(?: (→|←|\/) )?(?:右 (\d+)分)?$/);
  if (!m || (m[1] === undefined && m[3] === undefined)) return null;
  if ((m[2] !== undefined) !== (m[1] !== undefined && m[3] !== undefined)) return null;
  const fields: Record<string, unknown> = {};
  const left = Number(m[1] ?? 0) * 60;
  const right = Number(m[3] ?? 0) * 60;
  if (left > 0) fields.leftTime = left;
  if (right > 0) fields.rightTime = right;
  if (m[2] === '→') fields.last = 'right';
  if (m[2] === '←') fields.last = 'left';
  return { type: 'BreastFeeding', fields };
}

function poop(rest: string): Parsed | null {
  if (rest === '') return { type: 'Poop', fields: {} };
  const inner = rest.match(/^\((.*)\)$/)?.[1];
  if (!inner) return null;
  const details: Record<string, string> = {};
  let next = 0;
  for (const token of inner.split('/')) {
    const bracketed = token.match(/^\((.*)\)$/)?.[1];
    // 括弧で囲まれた語は硬さ（「ふつう」が量と硬さの両方にあるため）
    const i =
      bracketed !== undefined
        ? POOP_SLOTS[1]!.words[bracketed] && next <= 1 ? 1 : -1
        : POOP_SLOTS.findIndex((s, j) => j >= next && s.words[token]);
    if (i < 0) return null;
    const word = bracketed ?? token;
    details[POOP_SLOTS[i]!.key] = POOP_SLOTS[i]!.words[word]!;
    next = i + 1;
  }
  return { type: 'Poop', fields: { details } };
}

function parseItem(item: string): Parsed | null {
  const sp = item.indexOf(' ');
  const label = sp < 0 ? item : item.slice(0, sp);
  const rest = sp < 0 ? '' : item.slice(sp + 1);
  if (label in SIMPLE) {
    // 寝る・起きるの「(2時間25分)」「( ! )」は読み捨てる
    if ((label === '寝る' || label === '起きる') && /^(\(\d+時間\d+分\)|\( ! \))?$/.test(rest)) return { type: SIMPLE[label]!, fields: {} };
    return rest === '' ? { type: SIMPLE[label]!, fields: {} } : null;
  }
  if (label in MEASURE) return measure(label, rest);
  if (label === '母乳') return breast(rest);
  if (label === 'うんち') return poop(rest);
  const custom = label.match(/^カスタム(\d+)$/);
  if (custom && rest === '') return { type: `Custom${custom[1]}`, fields: {} };
  return null;
}

type Pending = { day: string; hhmm: string; parsed: Parsed; memo: string[] };

export function parseTextExport(text: string): TextExportResult {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const events: FeedEvent[] = [];
  const days: string[] = [];
  const seq = new Map<string, number>();
  let diaryLines = 0;
  let day: string | null = null;
  let childName: string | null = null;
  let expectName = false;
  let inDiary = false;
  let current: Pending | null = null;

  const flush = () => {
    if (!current) return;
    const { day: d, hhmm, parsed } = current;
    const key = `${d}T${hhmm}:${parsed.type}`;
    const n = (seq.get(key) ?? 0) + 1;
    seq.set(key, n);
    const memo = current.memo.join('\n').trim();
    const raw: Record<string, unknown> = {
      event_id: `text:${key}:${n}`,
      datetime: new Date(`${d}T${hhmm}:00+09:00`).toISOString(),
      type: parsed.type,
      ...parsed.fields,
      ...(memo ? { memo } : {}),
    };
    events.push(normalizeRecord(raw)!);
    current = null;
  };

  for (const [i, line] of lines.entries()) {
    const no = i + 1;
    if (line.startsWith('----------') || line.startsWith('【ぴよログ】')) {
      flush();
      day = null;
      inDiary = false;
      continue;
    }
    const d = line.match(DAY);
    if (d) {
      flush();
      day = `${d[1]}-${d[2]!.padStart(2, '0')}-${d[3]!.padStart(2, '0')}`;
      if (Number.isNaN(Date.parse(day))) return { ok: false, line: no, message: '日付が読めません' };
      days.push(day);
      expectName = true;
      inDiary = false;
      continue;
    }
    if (day === null) {
      if (line.trim() !== '') return { ok: false, line: no, message: '日付の前に行があります' };
      continue;
    }
    if (expectName) {
      expectName = false;
      const name = line.replace(/ \(\d+か月\d+日\)$/, '');
      if (childName !== null && name !== childName) return { ok: false, line: no, message: '子どもの名前が日によって違います' };
      childName = name;
      continue;
    }
    if (SUMMARY.test(line)) {
      flush();
      inDiary = true;
      continue;
    }
    if (inDiary) {
      if (line.trim() !== '') diaryLines++;
      continue;
    }
    const r = line.match(RECORD);
    if (r) {
      flush();
      const [item, ...memo] = r[3]!.split('   ');
      const parsed = parseItem(item!.trim());
      // メモの中身はエラーに出さない
      if (!parsed) return { ok: false, line: no, message: `読めない項目です：${item!.trim().split(' ')[0]}` };
      current = { day, hhmm: `${r[1]}:${r[2]}`, parsed, memo: [memo.join('   ').trim()] };
      continue;
    }
    if (current) {
      current.memo.push(line.trimEnd());
      continue;
    }
    if (line.trim() !== '') return { ok: false, line: no, message: '記録の前に行があります' };
  }
  flush();
  return { ok: true, export: { events, days, diaryLines } };
}
