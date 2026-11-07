import pino from 'pino';

type Sink = { write: (line: string) => void };

// 最後の防御：フィードURLらしき文字列を伏せる
const FEED_URL = /(?:https?:\/\/)?feed\.piyolog\.com\/v1\/feed\/[^\s"'\\]*/g;

export function scrubFeedUrls(line: string): string {
  return line.replace(FEED_URL, '[REDACTED]');
}

export function createLogger(sink: Sink = process.stdout, level = process.env.LOG_LEVEL ?? 'info') {
  return pino(
    {
      level,
      redact: {
        paths: ['url', 'href', 'headers', '*.url', '*.href', '*.headers'],
        censor: '[REDACTED]',
      },
    },
    { write: (line: string) => sink.write(scrubFeedUrls(line)) },
  );
}

export type Logger = ReturnType<typeof createLogger>;
