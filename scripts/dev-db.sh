#!/usr/bin/env bash
# ローカル開発・テスト用の postgres:18 を起動する。
#   scripts/dev-db.sh        起動（既にあれば start）
#   scripts/dev-db.sh stop   停止
#   scripts/dev-db.sh rm     停止してデータごと削除
set -euo pipefail

name=baby-portal-db
port=${DEV_DB_PORT:-55432}
runtime=${CONTAINER:-$(command -v podman >/dev/null && echo podman || echo docker)}

case "${1:-up}" in
  up)
    if "$runtime" container exists "$name" 2>/dev/null || "$runtime" inspect "$name" >/dev/null 2>&1; then
      "$runtime" start "$name" >/dev/null
    else
      "$runtime" run -d --name "$name" -p "127.0.0.1:${port}:5432" \
        -e POSTGRES_USER=postgres -e POSTGRES_PASSWORD=postgres \
        docker.io/library/postgres:18 >/dev/null
    fi
    until "$runtime" exec "$name" pg_isready -U postgres >/dev/null 2>&1; do sleep 1; done
    echo "TEST_DATABASE_URL=postgres://postgres:postgres@127.0.0.1:${port}/postgres"
    ;;
  stop) "$runtime" stop "$name" >/dev/null ;;
  rm) "$runtime" rm -f "$name" >/dev/null ;;
  *) echo "usage: $0 [up|stop|rm]" >&2; exit 2 ;;
esac
