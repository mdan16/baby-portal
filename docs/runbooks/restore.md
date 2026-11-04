# リストア手順

> 骨組み。M5 で実際に戻してみて、コマンドと所要時間を書き足す。

## 前提

- restic のパスワード（パスワードマネージャー）
- S3 の読み取りができるキー（バックアップ用のIAMユーザーでよい）
- 戻し先：Mac の docker、またはクラスタの別 Namespace

## 1. スナップショットを確認する

```sh
export RESTIC_REPOSITORY=s3:s3.ap-northeast-1.amazonaws.com/<bucket>
export RESTIC_PASSWORD=... AWS_ACCESS_KEY_ID=... AWS_SECRET_ACCESS_KEY=...
restic snapshots --tag daily
```

## 2. 取り出す

```sh
restic dump latest babyportal.dump > babyportal.dump
restic dump latest globals.sql     > globals.sql
```

## 3. 戻し先の postgres を用意する

```sh
docker run -d --name restore-test -e POSTGRES_PASSWORD=restore -p 55432:5432 postgres:18
```

## 4. 流し込む

```sh
psql -h localhost -p 55432 -U postgres -f globals.sql          # ロール（パスワードなし）
createdb -h localhost -p 55432 -U postgres babyportal
pg_restore -h localhost -p 55432 -U postgres -d babyportal --no-owner --role=app_owner babyportal.dump
```

## 5. 確認する

```sh
psql -h localhost -p 55432 -U postgres babyportal -c "
  select 'events', count(*), max(occurred_at) from piyolog.events
  union all select 'conditions', count(*), max(updated_at) from health.conditions
  union all select 'visits', count(*), max(updated_at) from health.visits
  union all select 'revisions', count(*), max(changed_at) from health.record_revisions;"
```

本番の同じクエリの結果（バックアップ時刻時点）と比べる。`scripts/kcli.sh restore-check`（M5 で追加） でも同じ確認ができるようにする。

## 6. 本番に戻す場合

1. portal と poller を止める：`kubectl scale deploy/portal --replicas=0`、`kubectl patch cronjob poller -p '{"spec":{"suspend":true}}'`
2. 既存のDBを別名に変える（消さない）：`alter database babyportal rename to babyportal_broken_<日付>`
3. 上の 4 を本番の postgres に対して行う。ロールのパスワードは Secret から設定し直す
4. migrate Job → portal → poller の順に戻す
5. 停止中に24時間を超えていたら、その期間のぴよログの記録は取れない。欠けた期間を記録しておく

## 記録

| 日付 | 戻し先 | スナップショット | 件数一致 | 所要時間 | メモ |
|---|---|---|---|---|---|
| | | | | | |
