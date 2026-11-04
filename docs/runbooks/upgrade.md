# アップグレード手順

> 骨組み。実際に行ったときに書き足す。

## K8s

- 自動更新は深夜に限る：`（ノードの自動更新を日曜 03:00-05:00 に限る）`
- チャンネルを上げる前に、[restore.md](restore.md) が通る最新のバックアップがあることを確認する
- `（K8s を1つ上のマイナーバージョンに上げる）` → `kubectl get nodes` → Pod がすべて戻ったことを確認する

## PostgreSQL のメジャーバージョン

イメージのタグを変えるだけでは上がらない（データディレクトリの形式が違う）。

1. portal を止め、poller を suspend する
2. `pg_dump -Fc` を取り、restic にも上げる
3. 新しいバージョンの StatefulSet を、**別のPVC** で立てる（既存のPVCは戻すときのために残す）
4. `pg_restore` → migrate Job → 件数を確認
5. portal と poller を戻す
6. 数週間問題がなければ、古いPVCを片付ける

停止は24時間以内に収める（ぴよログが欠けるため）。

## アプリ

`deploy.sh`：イメージをビルドして push → migrate Job → portal の rollout。マイグレーションは後方互換にする（列の削除は2回のリリースに分ける）。
