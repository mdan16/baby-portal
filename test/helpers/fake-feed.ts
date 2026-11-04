// 偽のフィードサーバー。パスごとに返す内容を差し替えられる
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

export type FakeResponse = { status: number; body?: unknown; raw?: string; delayMs?: number };

export type FakeFeed = {
  url: (secret?: string) => string;
  respond: (r: FakeResponse) => void;
  requests: string[];
  close: () => Promise<void>;
};

export async function startFakeFeed(): Promise<FakeFeed> {
  let next: FakeResponse = { status: 200, body: {} };
  const requests: string[] = [];
  const server: Server = createServer((req, res) => {
    requests.push(req.url ?? '');
    const r = next;
    setTimeout(() => {
      res.writeHead(r.status, { 'content-type': 'application/json; charset=utf-8' });
      res.end(r.raw ?? JSON.stringify(r.body ?? {}));
    }, r.delayMs ?? 0);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: (secret = 'secret-token') => `http://127.0.0.1:${port}/v1/feed/24h/feed-id/${secret}`,
    respond: (r) => {
      next = r;
    },
    requests,
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}
