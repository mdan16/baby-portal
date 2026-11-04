# 進捗

状態：`未着手` / `設計中` / `設計済` / `実装中` / `完了`

## M0 要件・設計

| 単位 | 状態 | メモ |
|---|---|---|
| 要件・設計・決定記録・runbook の骨組み | 完了 | `docs/` |
| 開発ルール（コミット単位・進捗管理） | 完了 | `CLAUDE.md` |

## M1 ポーラー＋PostgreSQL

| # | 単位 | 状態 | メモ |
|---|---|---|---|
| 1 | プロジェクトの雛形とローカル環境 | 完了 | `npm run check`、`npm test`（PG18 の一時DBで疎通確認） |
| 2 | DBスキーマ・ロール・マイグレーション | 完了 | `test/migrate.test.ts`（ロールごとの権限、再実行、パスワード設定） |
| 3 | フィードの取得と解析 | 完了 | `test/piyolog-parse.test.ts`、`test/piyolog-client.test.ts`（偽feedサーバーで各ステータス、URLが漏れないこと） |
| 4 | フィード同期（upsert・論理削除・バックオフ） | 完了 | `test/piyolog-sync.test.ts`（新規→編集→削除→復活、各エラーで events 不変、バックオフ、古いレスポンス、poller ロールで実行） |
| 5 | 睡眠区間と日次集計のビュー | 完了 | `test/piyolog-views.test.ts`（全 status、JST 日付、日またぎの分割、未入力は null） |
| 6 | ポーラーのエントリポイントと CLI | 完了 | `test/poller-cli.test.ts`（実プロセスで cli→poller、終了コード、ログにURLなし）、`npm run build`。`scripts/kcli.sh` は単位7で作る |
| 7 | K8s マニフェスト（postgres・migrate・poller） | 設計済 | design.md 7.5、7.7 |

## M2〜M6

未着手。
