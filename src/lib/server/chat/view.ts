// 保存した履歴を画面に出す形にする（docs/design.md 6.0.4）
import { PROPOSE_TOOLS } from '../domain/health/propose.ts';
import { READ_TOOLS } from '../domain/read/tools.ts';
import type { PendingCard } from '../domain/health/card.ts';
import type { StoredMessage } from './store.ts';

export type Bubble = { role: 'user'; text: string } | { role: 'assistant'; text: string; tools: string[]; cards: PendingCard[] };

// 「◯◯を調べています」→「◯◯を調べました」
export function doneLabel(toolName: string): string {
  const progress = [...READ_TOOLS, ...PROPOSE_TOOLS].find((t) => t.name === toolName)?.progress ?? '調べています';
  return progress.replace(/ています$/, 'ました');
}

type Block = { type: string; text?: string; name?: string; id?: string };

// cards：提案の tool_use の id → 確認カード
export function toBubbles(messages: StoredMessage[], cards: Map<string, PendingCard> = new Map()): Bubble[] {
  const out: Bubble[] = [];
  for (const m of messages) {
    const blocks = m.content as Block[];
    if (m.role === 'event') continue; // 確認カードの結果はカードの側に出す
    if (m.role === 'user') {
      // tool_result だけの user メッセージは出さない。発言は最後の text（先頭は送信日時）
      const texts = blocks.filter((b) => b.type === 'text');
      if (texts.length === 0) continue;
      out.push({ role: 'user', text: texts.at(-1)!.text ?? '' });
      continue;
    }
    // ツールを挟んで続いた assistant は1つの吹き出しにまとめる
    let last = out.at(-1);
    if (!last || last.role !== 'assistant') {
      last = { role: 'assistant', text: '', tools: [], cards: [] };
      out.push(last);
    }
    for (const b of blocks) {
      if (b.type === 'text' && b.text) last.text += (last.text ? '\n' : '') + b.text;
      if (b.type === 'tool_use' && b.name) last.tools.push(doneLabel(b.name));
      const card = b.type === 'tool_use' && b.id ? cards.get(b.id) : undefined;
      if (card) last.cards.push(card);
    }
  }
  return out;
}
