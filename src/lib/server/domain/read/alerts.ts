// ホーム画面のバナーとチャットで使うアラート（docs/design.md 4.4 / 5.2.1）
export type AlertLevel = 'warn' | 'caution';
export type AlertCode =
  | 'feed_never'
  | 'feed_stale_6h'
  | 'feed_stale_30m'
  | 'feed_unavailable'
  | 'feed_format'
  | 'url_expiring'
  | 'url_expired';

export type Alert = { level: AlertLevel; code: AlertCode; childId: number; message: string; days?: number };

export type FeedStatus = {
  lastSuccessAt: Date | null;
  lastErrorCode: string | null;
  consecutiveFailures: number;
  urlIssuedAt: string | null; // YYYY-MM-DD（JST の日付）
  expiresOn: string | null;
};

const MIN = 60_000;
const DAY = 86_400_000;
const FORMAT_ERRORS = new Set(['schema_mismatch', 'parse_error', 'feed_response_too_large']);
const EXPIRY_NOTICE_DAYS = 10;

// JST の日付（YYYY-MM-DD）
export function jstDate(at: Date): string {
  return new Date(at.getTime() + 9 * 60 * MIN).toISOString().slice(0, 10);
}

export function alertsFor(feed: FeedStatus | null, child: { id: number; displayName: string }, now: Date): Alert[] {
  const alerts: Alert[] = [];
  const add = (level: AlertLevel, code: AlertCode, message: string, days?: number) =>
    alerts.push({ level, code, childId: child.id, message, ...(days === undefined ? {} : { days }) });
  const who = child.displayName;

  if (!feed?.lastSuccessAt) {
    add('warn', 'feed_never', `${who}：ぴよログからまだ取得できていません`);
  } else {
    const minutes = Math.floor((now.getTime() - feed.lastSuccessAt.getTime()) / MIN);
    if (minutes >= 6 * 60) {
      add('warn', 'feed_stale_6h', `${who}：ぴよログの取得が${Math.floor(minutes / 60)}時間止まっています。24時間を過ぎるとデータが欠けます`);
    } else if (minutes >= 30) {
      add('caution', 'feed_stale_30m', `${who}：ぴよログの取得が${minutes}分止まっています`);
    }
  }

  if (feed?.lastErrorCode === 'feed_unavailable' && feed.consecutiveFailures >= 3) {
    add('warn', 'feed_unavailable', `${who}：フィードURLの再発行が必要です`);
  }
  if (feed?.lastErrorCode && FORMAT_ERRORS.has(feed.lastErrorCode)) {
    add('warn', 'feed_format', `${who}：ぴよログの形式が変わりました（管理者向け）`);
  }

  if (feed?.expiresOn) {
    const days = Math.round((Date.parse(feed.expiresOn) - Date.parse(jstDate(now))) / DAY);
    if (days <= 0) {
      add('warn', 'url_expired', `${who}：フィードURLの期限が切れています。再発行してください`);
    } else if (days <= EXPIRY_NOTICE_DAYS) {
      add('caution', 'url_expiring', `${who}：フィードURLが${days}日後に失効します`, days);
    }
  }
  return alerts;
}

export function sortAlerts(alerts: Alert[]): Alert[] {
  return [...alerts].sort((a, b) => (a.level === b.level ? 0 : a.level === 'warn' ? -1 : 1));
}
