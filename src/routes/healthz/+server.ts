// K8s の liveness / readiness 用。DB には触れない（docs/design.md 2.1）
import type { RequestHandler } from './$types';

export const GET: RequestHandler = () =>
  new Response('ok', { headers: { 'content-type': 'text/plain', 'cache-control': 'no-store' } });
