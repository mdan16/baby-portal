# アップグレード手順

> 骨組み。実際に行ったときに書き足す。

## K8s

- 自動更新は深夜に限る：`（ノードの自動更新を日曜 03:00-05:00 に限る）`
- チャンネルを上げる前に、[restore.md](restore.md) が通る最新のバックアップがあることを確認する
- `（K8s を1つ上のマイナーバージョンに上げる）` → `kubectl get nodes` → Pod がすべて戻ったことを確認する
- マイナーバージョンは1つずつ上げる。上げたら、containerd の設定を標準のテンプレートと比べる（OS の更新では書き換わらない）

  ```sh
  diff <標準の設定ディレクトリ>/ランタイムの設定ファイル <ランタイムの設定ディレクトリ>/ランタイムの設定ファイル
  ```

  2026-11 に 1.35（containerd 2.1）へ上げたとき、古い設定に `runtime_type = "io.containerd.runc.v1"` が残っていて、全 Pod が `containerd-shim-runc-v1` が無いと言って起動しなかった。`io.containerd.runc.v2` に直して `（K8s を再起動する）` で戻った

## PostgreSQL のメジャーバージョン

イメージのタグを変えるだけでは上がらない（データディレクトリの形式が違う）。

1. portal を止め、poller を suspend する
2. `pg_dump -Fc` を取り、restic にも上げる
3. 新しいバージョンの StatefulSet を、**別のPVC**（同じ `REPLACE_WITH_STORAGE_CLASS`）で立てる（今の `postgres-data` は戻すときのために残す）
4. `pg_restore` → migrate Job → 件数を確認
5. portal と poller を戻す
6. 数週間問題がなければ、古いPVCを片付ける

停止は24時間以内に収める（ぴよログが欠けるため）。

## アプリ

`deploy.sh`：イメージをビルドして push → migrate Job → portal の rollout。マイグレーションは後方互換にする（列の削除は2回のリリースに分ける）。
