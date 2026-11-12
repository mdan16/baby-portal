// チャットの発言を受け取り、返事を SSE で返す（docs/design.md 6.0.4）
import Anthropic from '@anthropic-ai/sdk';
import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { MAX_TEXT, runTurn, type ChatEvent } from '#lib/server/chat/loop.ts';
import { ConversationNotFound } from '#lib/server/chat/store.ts';
import { getPendingCard } from '#lib/server/domain/health/card.ts';
import { chatBackend } from '#lib/server/portal/claude.ts';
import { db, log } from '#lib/server/portal/context.ts';
import { formatSse } from '#lib/sse.ts';
import type { RequestHandler } from './$types';

const body = z.object({
  conversationId: z.number().int().positive().nullable(),
  text: z.string().min(1).max(MAX_TEXT),
  preset: z.literal('consult').nullish(),
});

export const POST: RequestHandler = async ({ request, locals }) => {
  const user = locals.user!; // hooks.server.ts で /api はログインが必須
  const backend = chatBackend();
  if (!backend) return json({ error: 'chat_unavailable' }, { status: 503 });
  if (!request.headers.get('content-type')?.startsWith('application/json')) return json({ error: 'bad_request' }, { status: 400 });
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return json({ error: 'bad_request' }, { status: 400 });

  let closed = false;
  const stream = new ReadableStream<string>({
    start(controller) {
      // pending はカードのデータを引いてから送る。順番を保つため、送るのは1本の鎖でつなぐ
      let queue = Promise.resolve();
      const emit = (e: ChatEvent) => {
        queue = queue.then(async () => {
          const { type, ...rest } = e;
          const data = e.type === 'pending' ? { card: await getPendingCard(db(), e.pendingId) } : rest;
          if (closed) return; // ブラウザが離れても、ループは最後まで動かして保存する
          controller.enqueue(formatSse(type, data));
        }).catch((err: unknown) => log.error({ err }, 'chat emit failed'));
      };
      runTurn(
        { sql: db(), stream: backend.stream, models: backend.models, now: () => new Date() },
        { userId: user.id, ...parsed.data },
        emit,
      )
        .catch((e: unknown) => {
          if (e instanceof ConversationNotFound) {
            emit({ type: 'error', message: '会話が見つかりません' });
          } else if (e instanceof Anthropic.APIError) {
            log.warn({ status: e.status, kind: e.constructor.name }, 'anthropic api error');
            emit({ type: 'error', message: 'Claude に接続できませんでした。しばらくしてからお試しください。' });
          } else {
            log.error({ err: e }, 'chat failed');
            emit({ type: 'error', message: 'うまくいきませんでした。もう一度お試しください。' });
          }
        })
        .finally(async () => {
          await queue;
          if (!closed) controller.close();
          closed = true;
        });
    },
    cancel() {
      closed = true;
    },
  });
  return new Response(stream.pipeThrough(new TextEncoderStream()), {
    headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-store', 'x-accel-buffering': 'no' },
  });
};
