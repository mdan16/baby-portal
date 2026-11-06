import { expect, test } from 'vitest';
import { formatSse, parseSse } from '../src/lib/sse.ts';

test('組み立てたものを読み戻せる。途中で切れた分は次に回す', () => {
  const all = formatSse('text', { text: '改行\nを含む' }) + formatSse('done', {});
  const cut = all.length - 5;
  const a = parseSse(all.slice(0, cut));
  expect(a.events).toEqual([{ type: 'text', data: { text: '改行\nを含む' } }]);
  const b = parseSse(a.rest + all.slice(cut));
  expect(b.events).toEqual([{ type: 'done', data: {} }]);
  expect(b.rest).toBe('');
});
