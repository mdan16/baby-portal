import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { createLogger, scrubFeedUrls } from '../src/lib/server/log.ts';
import { fetchFeed } from '../src/lib/server/piyolog/client.ts';
import { startFakeFeed, type FakeFeed } from './helpers/fake-feed.ts';

let feed: FakeFeed;
beforeAll(async () => {
  feed = await startFakeFeed();
});
afterAll(async () => {
  await feed.close();
});

describe('fetchFeed', () => {
  test('200 は本文を返す', async () => {
    feed.respond({ status: 200, body: { schema_version: 1 } });
    expect(await fetchFeed(feed.url())).toEqual({ ok: true, status: 200, body: { schema_version: 1 } });
  });

  test.each([
    [404, 'feed_unavailable', false],
    [413, 'feed_response_too_large', false],
    [429, 'rate_limit_exceeded', true],
    [500, 'server_error', true],
    [503, 'server_error', true],
    [400, 'http_error', false],
    [302, 'http_error', false],
  ])('%i → %s', async (status, code, retryable) => {
    feed.respond({ status, body: { error: { code: 'x', message: 'y' } } });
    const r = await fetchFeed(feed.url());
    expect(r).toMatchObject({ ok: false, error: { code, status, retryable } });
  });

  test('JSON でない 200 は invalid_json', async () => {
    feed.respond({ status: 200, raw: '<html>' });
    expect(await fetchFeed(feed.url())).toMatchObject({ ok: false, error: { code: 'invalid_json', retryable: false } });
  });

  test('タイムアウト', async () => {
    feed.respond({ status: 200, body: {}, delayMs: 300 });
    expect(await fetchFeed(feed.url(), { timeoutMs: 50 })).toMatchObject({ ok: false, error: { code: 'timeout', retryable: true } });
  });

  test('接続できない', async () => {
    const r = await fetchFeed('http://127.0.0.1:1/v1/feed/24h/feed-id/secret-token');
    expect(r).toMatchObject({ ok: false, error: { code: 'network_error', retryable: true } });
  });

  test('失敗の結果に URL や秘密の文字列が含まれない', async () => {
    const results = [];
    for (const status of [404, 429, 500]) {
      feed.respond({ status });
      results.push(await fetchFeed(feed.url('very-secret-value')));
    }
    results.push(await fetchFeed('http://127.0.0.1:1/v1/feed/24h/feed-id/very-secret-value'));
    expect(JSON.stringify(results)).not.toContain('very-secret-value');
  });
});

describe('ログ', () => {
  test('url・headers は伏せられ、本文中のフィードURLも置き換えられる', () => {
    const lines: string[] = [];
    const log = createLogger({ write: (l) => lines.push(l) });
    const secretUrl = 'https://feed.piyolog.com/v1/feed/24h/abc/very-secret-value';
    log.info({ url: secretUrl, req: { url: secretUrl, headers: { a: 1 } } }, 'fetch');
    log.error(`failed: ${secretUrl}`);
    const out = lines.join('');
    expect(out).not.toContain('very-secret-value');
    expect(out).toContain('[REDACTED]');
  });

  test('scrubFeedUrls はスキームなしにも効く', () => {
    expect(scrubFeedUrls('x feed.piyolog.com/v1/feed/24h/a/b y')).toBe('x [REDACTED] y');
  });
});
