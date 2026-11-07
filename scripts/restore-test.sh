#!/usr/bin/env bash
# 最新のバックアップを使い捨ての postgres:18 に戻し、件数を表示する（docs/design.md 8.3、docs/runbooks/restore.md）
#   事前に：RESTIC_REPOSITORY、RESTIC_PASSWORD（S3 なら AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY）を設定する
#   SNAPSHOT=latest PORT=55433 scripts/restore-test.sh
set -euo pipefail

snapshot=${SNAPSHOT:-latest}
port=${PORT:-55433}
runtime=${CONTAINER:-$(command -v podman >/dev/null && echo podman || echo docker)}
name=baby-portal-restore-test
: "${RESTIC_REPOSITORY:?RESTIC_REPOSITORY を設定してください}" "${RESTIC_PASSWORD:?RESTIC_PASSWORD を設定してください}"

tmp=$(mktemp -d)
cleanup() {
  "$runtime" rm -f "$name" >/dev/null 2>&1 || true
  rm -rf "$tmp"
}
trap cleanup EXIT

restic snapshots --tag daily --latest 1
restic restore "$snapshot" --tag daily --target "$tmp" >/dev/null
dump=$(find "$tmp" -name babyportal.dump)
globals=$(find "$tmp" -name globals.sql)
[ -n "$dump" ] && [ -n "$globals" ] || { echo "スナップショットにダンプがありません" >&2; exit 1; }

"$runtime" rm -f "$name" >/dev/null 2>&1 || true
"$runtime" run -d --name "$name" -e POSTGRES_PASSWORD=restore -p "127.0.0.1:${port}:5432" docker.io/library/postgres:18 >/dev/null
for _ in $(seq 60); do
  "$runtime" exec "$name" pg_isready -U postgres -q 2>/dev/null && break
  sleep 1
done

# globals はロール（パスワードなし）。既にあるロール（postgres など）の CREATE は失敗するので、エラーは無視する。
# 本番の所有者 app_owner は、globals に無くても（開発用の DB から取ったときなど）先に作っておく
"$runtime" exec "$name" psql -q -U postgres -c \
  "do \$\$ begin create role app_owner login superuser; exception when duplicate_object then null; end \$\$"
"$runtime" exec -i "$name" psql -q -U postgres -v ON_ERROR_STOP=0 <"$globals" >/dev/null 2>&1 || true
"$runtime" exec "$name" createdb -U postgres -O app_owner babyportal
"$runtime" exec -i "$name" pg_restore -U postgres -d babyportal --exit-on-error <"$dump"

"$runtime" exec -i "$name" psql -U postgres -d babyportal <<'SQL'
select 'piyolog.events' as "table", count(*) as rows, max(occurred_at)::text as latest from piyolog.events
union all select 'piyolog.feed_fetches', count(*), max(started_at)::text from piyolog.feed_fetches
union all select 'app.users', count(*), max(created_at)::text from app.users
union all select 'app.passkeys', count(*), max(created_at)::text from app.passkeys;
SQL
echo "戻せました（コンテナとダンプは消します）"
