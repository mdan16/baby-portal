// Anthropic の SDK を StreamFn にする（docs/design.md 6.0.3 / 6.0.4）。portal からだけ使う
import Anthropic from '@anthropic-ai/sdk';
import type { Models, StreamFn } from '../chat/loop.ts';
import { config } from './config.ts';

let client: Anthropic | undefined;

// API キーが無ければ null（チャットを「準備中」にする）
export function chatBackend(): { stream: StreamFn; models: Models } | null {
  const c = config();
  if (!c.ANTHROPIC_API_KEY) return null;
  client ??= new Anthropic({ apiKey: c.ANTHROPIC_API_KEY });
  const api = client;
  return {
    models: { daily: c.MODEL_DAILY, consult: c.MODEL_CONSULT },
    stream: async (params, onText) => {
      const s = api.beta.messages.stream(params);
      s.on('text', onText);
      return s.finalMessage();
    },
  };
}
