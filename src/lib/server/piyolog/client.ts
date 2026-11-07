// フィードの取得。URL・レスポンス本文・元の例外は結果に含めない

export type FeedErrorCode =
  | 'feed_unavailable'
  | 'feed_response_too_large'
  | 'rate_limit_exceeded'
  | 'server_error'
  | 'http_error'
  | 'network_error'
  | 'timeout'
  | 'invalid_json';

export type FeedError = {
  code: FeedErrorCode;
  status?: number;
  retryable: boolean;
  message: string;
};

export type FeedResult = { ok: true; status: 200; body: unknown } | { ok: false; error: FeedError };

const MESSAGES: Record<FeedErrorCode, string> = {
  feed_unavailable: 'フィードが利用できません（URLの失効・取り消しの可能性）',
  feed_response_too_large: 'フィードのレスポンスが大きすぎます',
  rate_limit_exceeded: 'フィードのアクセス制限にかかりました',
  server_error: 'フィードのサーバーエラーです',
  http_error: 'フィードが想定外のHTTPステータスを返しました',
  network_error: 'フィードに接続できませんでした',
  timeout: 'フィードの取得がタイムアウトしました',
  invalid_json: 'フィードのレスポンスがJSONではありません',
};

const RETRYABLE: ReadonlySet<FeedErrorCode> = new Set(['rate_limit_exceeded', 'server_error', 'network_error', 'timeout']);

function feedError(code: FeedErrorCode, status?: number): FeedResult {
  return { ok: false, error: { code, status, retryable: RETRYABLE.has(code), message: MESSAGES[code] } };
}

function codeForStatus(status: number): FeedErrorCode {
  if (status === 404) return 'feed_unavailable';
  if (status === 413) return 'feed_response_too_large';
  if (status === 429) return 'rate_limit_exceeded';
  if (status >= 500) return 'server_error';
  return 'http_error';
}

export async function fetchFeed(
  url: string,
  options: { timeoutMs?: number; fetch?: typeof fetch } = {},
): Promise<FeedResult> {
  const doFetch = options.fetch ?? fetch;
  let res: Response;
  try {
    res = await doFetch(url, {
      redirect: 'manual',
      signal: AbortSignal.timeout(options.timeoutMs ?? 20_000),
      headers: { accept: 'application/json' },
    });
  } catch (e) {
    const name = (e as { name?: string }).name;
    return feedError(name === 'TimeoutError' || name === 'AbortError' ? 'timeout' : 'network_error');
  }

  if (res.status !== 200) {
    await res.body?.cancel().catch(() => {});
    return feedError(codeForStatus(res.status), res.status);
  }

  try {
    return { ok: true, status: 200, body: await res.json() };
  } catch (e) {
    const name = (e as { name?: string }).name;
    return feedError(name === 'TimeoutError' || name === 'AbortError' ? 'timeout' : 'invalid_json', 200);
  }
}
