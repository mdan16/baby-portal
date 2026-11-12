import { expect, test } from 'vitest';
import { toBubbles } from '../src/lib/server/chat/view.ts';

test('toBubbles：送信日時と tool_result を出さず、ツールを挟んだ返事は1つにまとめる', () => {
  const m = (seq: number, role: 'user' | 'assistant', content: unknown[]) => ({ seq, role, content, model: null }) as never;
  expect(
    toBubbles([
      m(0, 'user', [{ type: 'text', text: '（送信日時：…）' }, { type: 'text', text: '今日のミルクは？' }]),
      m(1, 'assistant', [{ type: 'thinking', thinking: '' }, { type: 'text', text: '調べます。' }, { type: 'tool_use', name: 'get_feeding', input: {} }]),
      m(2, 'user', [{ type: 'tool_result', tool_use_id: 't', content: '{}' }]),
      m(3, 'assistant', [{ type: 'text', text: '120ml です。' }]),
      m(4, 'user', [{ type: 'text', text: '（送信日時：…）' }, { type: 'text', text: 'ありがとう' }]),
    ]),
  ).toEqual([
    { role: 'user', text: '今日のミルクは？' },
    { role: 'assistant', text: '調べます。\n120ml です。', tools: ['授乳とミルクを調べました'], cards: [] },
    { role: 'user', text: 'ありがとう' },
  ]);
});
