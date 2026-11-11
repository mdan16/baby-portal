# リストア手順

バックアップ（restic → S3）から PostgreSQL を戻す。初回の設定は [backup-setup.md](backup-setup.md)。

## 前提

- restic のパスワード（パスワードマネージャー）
- S3 の読み取りができるキー（バックアップ用の IAM ユーザーでよい）
- Mac に `restic` と podman（または docker）

```sh
export RESTIC_REPOSITORY=s3:s3.ap-northeast-1.amazonaws.com/<bucket>
read -s RESTIC_PASSWORD; export RESTIC_PASSWORD
read -s AWS_ACCESS_KEY_ID; export AWS_ACCESS_KEY_ID
read -s AWS_SECRET_ACCESS_KEY; export AWS_SECRET_ACCESS_KEY
restic snapshots --tag daily
```

スナップショットには `/work/dump/globals.sql`（ロール。パスワードなし）と `/work/dump/babyportal.dump`（`pg_dump -Fc`）が入っている。

## 1. 戻せるかを確かめる（必要なときに）

```sh
scripts/restore-test.sh                 # 最新。特定の版は SNAPSHOT=<ID>
```

使い捨ての postgres:18 に戻して件数を表示し、終わったらコンテナとダンプを消す。本番の件数（[backup-setup.md](backup-setup.md) の 6）と比べて、下の「記録」に書く。

## 2. 取り出すだけの場合

```sh
dir=$(mktemp -d)
restic restore latest --tag daily --target "$dir"
ls "$dir/work/dump"
```

使い終わったら `rm -rf "$dir"`。健康記録が入っているので、ほかの場所にコピーしない。

## 3. 本番に戻す場合

1. portal と poller を止める：`kubectl scale deploy/baby-portal --replicas=0`、`kubectl patch cronjob poller -p '{"spec":{"suspend":true}}'`
2. 既存のDBを別名に変える（消さない）：`alter database babyportal rename to babyportal_broken_<日付>`
3. 本番の postgres に流し込む：`kubectl cp` で2つのファイルを `postgres-0` に置き、`psql -f globals.sql`（既にあるロールのエラーは無視してよい）→ `createdb -O app_owner babyportal` → `pg_restore -d babyportal`。続けて migrate Job を流し、ロールのパスワードを Secret の値に設定し直す
4. migrate Job → portal → poller の順に戻す
5. 停止中に24時間を超えていたら、その期間のぴよログの記録は取れない。欠けた期間を記録しておく

## 記録

| 日付 | 戻し先 | スナップショット | 件数一致 | 所要時間 | メモ |
|---|---|---|---|---|---|
| | | | | | |
