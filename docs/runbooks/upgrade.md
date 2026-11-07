# アップグレード手順

> 骨組み。実際に行ったときに書き足す。

## K8s

具体的なコマンドは `docs/local/` に書く。

- 自動更新は深夜（日曜 03:00-05:00）に限る
- 上げる前に、[restore.md](restore.md) が通る最新のバックアップがあることを確認する
- マイナーバージョンは1つずつ上げる。上げるたびに `kubectl get nodes` と `kubectl get pods -A` で、すべて戻ったことを確認する
- 上げたら、コンテナランタイムの設定ファイルを標準の設定と比べる（更新で書き換わらないことがある）
  - 2026-11 に containerd 2 の版へ上げたとき、古い設定に `runtime_type = "io.containerd.runc.v1"` が残っていて、全 Pod が `containerd-shim-runc-v1` が無いと言って起動しなかった。`io.containerd.runc.v2` に直して K8s を再起動したら戻った

## PostgreSQL のメジャーバージョン

イメージのタグを変えるだけでは上がらない（データディレクトリの形式が違う）。

1. portal を止め、poller を suspend する
2. `pg_dump -Fc` を取り、restic にも上げる
3. 新しいバージョンの StatefulSet を、**別のPVC**（同じ StorageClass）で立てる（今の `postgres-data` は戻すときのために残す）
4. `pg_restore` → migrate Job → 件数を確認
5. portal と poller を戻す
6. 数週間問題がなければ、古いPVCを片付ける

停止は24時間以内に収める（ぴよログが欠けるため）。

## アプリ

`deploy.sh`：イメージをビルドして push → migrate Job → portal の rollout。マイグレーションは後方互換にする（列の削除は2回のリリースに分ける）。
