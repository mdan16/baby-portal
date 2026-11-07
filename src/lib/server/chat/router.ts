// モデルの振り分け（docs/design.md 6.3）。症状や不安の語があれば相談用のモデルにする
export type Tier = 'daily' | 'consult';

// 症状・不安を表す語（ひらがな・漢字の両方）
export const CONSULT_WORDS = [
  '熱', 'ねつ', '発熱', '咳', 'せき', '吐', '嘔吐', '発疹', 'ぶつぶつ', '湿疹', '下痢', 'げり', '便秘', 'ぐったり',
  '痙攣', 'けいれん', '鼻水', '鼻づまり', '血', '腫れ', 'はれ', '痛', 'いたい', '泣き止まない', '元気がない', '飲まない',
  '心配', 'しんぱい', '不安', '大丈夫', 'だいじょうぶ', '病院', '受診', '小児科', '救急', '薬', 'くすり', '予防接種', 'ワクチン',
];

export function chooseTier(text: string, o: { preset?: 'consult' | null; current?: Tier | null } = {}): Tier {
  if (o.current === 'consult' || o.preset === 'consult') return 'consult';
  return CONSULT_WORDS.some((w) => text.includes(w)) ? 'consult' : 'daily';
}
