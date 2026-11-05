# baby-portal 開発ルール

## ドキュメント

- 要件：`docs/requirements.md`、設計：`docs/design.md`、決定記録：`docs/decisions.md`、運用手順：`docs/runbooks/`
- 叩きの「決定事項」は変えない。設計を変えるときは `docs/decisions.md` に理由を書く

## 自宅の基盤の情報はコミットしない

リポジトリは公開する前提で書く。自宅の基盤を特定できる情報は、コミット（ファイルの中身・コミットメッセージ）に入れない。

- 対象：K8s のディストリビューション、NAS・ルーターなどの製品名、CNI・LB・CSI ドライバの名前、ホスト名、IP アドレス、StorageClass 名、tailnet 名、ノードのパス
- アプリの技術（PostgreSQL、SvelteKit、Tailscale、AWS S3、ぴよログなど）は書いてよい
- 実際の値は gitignore した場所に置く：K8s の値は `deploy/k8s/overlays/home/`（雛形は `overlays/example/`）、メモは `docs/local/`
- コミットの前に確認する：`git diff --cached | grep -i -E '<自宅の固有名詞>'`

## コミットの単位：設計 → 実装

作業は小さな単位（例：M1 の「DBスキーマ」「フィードの解析」）に分け、単位ごとに次の順でコミットする。

1. **設計コミット**：その単位の設計を `docs/design.md`（必要なら `docs/decisions.md`）に書く・更新する。コード変更は含めない
   - メッセージ例：`docs(m1): フィード同期の設計を詳細化`
2. **実装コミット**：設計どおりに実装し、テストを通す。設計と食い違ったら、先に設計を直してコミットしてから実装する
   - メッセージ例：`feat(m1): フィード同期（upsert・論理削除）を実装`

1つのコミットに複数の単位を混ぜない。

## 進捗

- 進捗は `docs/progress.md` で管理する。単位に着手したとき・設計/実装をコミットしたときに更新し、そのコミットに含める
- 状態：`未着手` / `設計中` / `設計済` / `実装中` / `完了`。完了時は確認方法（実行したテストなど）も書く

## 開発環境

- Node 22、パッケージマネージャは npm
- ローカルの PostgreSQL はコンテナで起動する（`scripts/dev-db.sh`。podman / docker のどちらでも動く）
