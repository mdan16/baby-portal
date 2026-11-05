// K8s の liveness / readiness 用。設定を検証するだけで、DB には触れない（docs/design.md 2.1 / 5.1.1）
import { config } from '#lib/server/portal/config.ts';
import type { RequestHandler } from './$types';

const headers = { 'content-type': 'text/plain', 'cache-control': 'no-store' };

export const GET: RequestHandler = () => {
  try {
    config();
  } catch (e) {
    return new Response((e as Error).message, { status: 500, headers });
  }
  return new Response('ok', { headers });
};
