#!/usr/bin/env bash
# 日次バックアップ（docs/design.md 8.1）
#   必要な環境変数：RESTIC_REPOSITORY、RESTIC_PASSWORD、PGPASSWORD（backup ロール）、S3 なら AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY
#   PGHOST（既定 postgres）、PGDATABASE（既定 babyportal）、WORK（既定 /work）、TODAY（テスト用。既定は今日の曜日と日付）
set -euo pipefail

export PGHOST=${PGHOST:-postgres} PGUSER=${PGUSER:-backup} PGDATABASE=${PGDATABASE:-babyportal}
work=${WORK:-/work}
export RESTIC_CACHE_DIR=${RESTIC_CACHE_DIR:-$work/cache}
today=${TODAY:-$(TZ=Asia/Tokyo date +%u-%d)} # 曜日（1-7、7=日曜）-日

stage=start
# 結果を app.system_status に書く。message には段階の名前だけを入れ、コマンドの出力は入れない
record() {
  psql -v ON_ERROR_STOP=1 -qAt -v ok="$1" -v msg="$2" <<'SQL' >/dev/null || echo "system_status に書けませんでした" >&2
insert into app.system_status (key, ok, message, at) values ('backup', :'ok', :'msg', now())
on conflict (key) do update set ok = excluded.ok, message = excluded.message, at = excluded.at;
SQL
}
trap 'record false "failed at ${stage}"' ERR

dump=$work/dump
rm -rf "$dump" && mkdir -p "$dump" "$RESTIC_CACHE_DIR"

stage=pg_dumpall
pg_dumpall --globals-only --no-role-passwords -f "$dump/globals.sql"
stage=pg_dump
pg_dump -Fc -f "$dump/babyportal.dump" "$PGDATABASE"
stage=pg_restore_list
pg_restore --list "$dump/babyportal.dump" >/dev/null

stage=restic_init
restic cat config >/dev/null 2>&1 || restic init
stage=restic_backup
snapshot=$(restic backup "$dump" --tag daily --host baby-portal --json | sed -n 's/.*"snapshot_id":"\([0-9a-f]\{8\}\).*/\1/p')

stage=restic_forget
prune=()
[ "${today%%-*}" = 7 ] && prune=(--prune)
restic forget --tag daily --host baby-portal --keep-daily 7 --keep-weekly 4 --keep-monthly 12 "${prune[@]}"
if [ "${today#*-}" = 01 ]; then
  stage=restic_check
  restic check --read-data-subset=10%
fi

size=$(du -k "$dump/babyportal.dump" | cut -f1)
rm -rf "$dump"
trap - ERR
record true "snapshot ${snapshot} (${size} KiB)"
echo "backup ok: snapshot ${snapshot} (${size} KiB)"
