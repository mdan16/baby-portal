# 進捗

状態：`未着手` / `設計中` / `設計済` / `実装中` / `完了`

## M0 要件・設計

| 単位 | 状態 | メモ |
|---|---|---|
| 要件・設計・決定記録・runbook の骨組み | 完了 | `docs/` |
| 開発ルール（コミット単位・進捗管理） | 完了 | `CLAUDE.md` |
| ローカルの一括起動（compose） | 完了 | `compose.yaml`・`docker/dev/`・`scripts/dev-setup.ts`。podman compose で `up --build` → 招待の URL が出る → ソフトウェア認証器でパスキー登録・ホーム／チャット／設定が 200 → `down`・`up` で「登録済み」と出てデータが残る → ソースの変更がポーリングで反映される。`npm run check`、`npm test` 148件 |
| compose でぴよログを取り込む | 完了 | `compose.yaml` の `poller`、`scripts/dev-setup.ts` の子どもの登録。`.env` に偽のフィード（フィクスチャを返す HTTP サーバー）の URL と表示名を書いて `up` → 子どもが登録され、poller が間隔ごとに取得（4件 inserted → 以降は変化なし）。`.env` が無くても起動し、poller は「子どもがいない」と出して待つ。`npm run check`、`npm test` 228件 |
| CI（GitHub Actions） | 完了 | `.github/workflows/ci.yml`。PR #3 で `test`（check・テスト 19 ファイル・build）と `manifests`（kubeconform 15 リソース・暗号化の確認）が通った |

## M1 ポーラー＋PostgreSQL

| # | 単位 | 状態 | メモ |
|---|---|---|---|
| 1 | プロジェクトの雛形とローカル環境 | 完了 | `npm run check`、`npm test`（PG18 の一時DBで疎通確認） |
| 2 | DBスキーマ・ロール・マイグレーション | 完了 | `test/migrate.test.ts`（ロールごとの権限、再実行、パスワード設定） |
| 3 | フィードの取得と解析 | 完了 | `test/piyolog-parse.test.ts`、`test/piyolog-client.test.ts`（偽feedサーバーで各ステータス、URLが漏れないこと） |
| 4 | フィード同期（upsert・論理削除・バックオフ） | 完了 | `test/piyolog-sync.test.ts`（新規→編集→削除→復活、各エラーで events 不変、バックオフ、古いレスポンス、poller ロールで実行） |
| 5 | 睡眠区間と日次集計のビュー | 完了 | `test/piyolog-views.test.ts`（全 status、JST 日付、日またぎの分割、未入力は null） |
| 6 | ポーラーのエントリポイントと CLI | 完了 | `test/poller-cli.test.ts`（実プロセスで cli→poller、終了コード、ログにURLなし）、`npm run build`。`scripts/kcli.sh` は単位7で作る |
| 7 | K8s マニフェスト（postgres・migrate・poller） | 完了 | イメージは GHCR（`ghcr.io/mdan16/baby-portal`、pull は `ghcr-pull`）。 kustomize の出力を kubeconform で検証（7リソース）。イメージをビルドし、コンテナから migrate → cli → poller（poller ロール）→ ビューまでをローカルDBで確認 |
| 8 | PVC を Retain の StorageClass で新規作成（既存PVCが無かったため） | 完了 | overlay に `postgres-pvc.yaml`（10Gi）。kustomize の出力を kubeconform で検証（8リソース）。runbook の手順3・6を更新。実際に Bound するかはデプロイ時に確認 |
| 9 | 自宅の基盤の情報をリポジトリから外す（overlay の雛形化、`docs/local/`） | 完了 | overlay を `overlays/example`（雛形）にし、`overlays/home` と `docs/local/` を gitignore。`deploy.sh` は overlay が無い・`REPLACE_WITH_` が残っていると止まる。履歴を書き換え、全コミットの中身とメッセージに固有名詞が無いことを `git grep` で確認 |
| 10 | 授乳の秒数が小数で来る問題（実データでポーラーが落ちた） | 完了 | `leftTime` / `rightTime` を四捨五入して整数秒にする。`test/piyolog-parse.test.ts`・`test/piyolog-sync.test.ts` に小数秒のケースを追加（修正前は本番と同じ `invalid input syntax for type integer` で失敗することを確認）、`npm test`・`npm run check`、`npm test` 228件 |
| 11 | テキストのエクスポートの取り込み（ポーラーを動かす前の記録） | 完了 | `src/lib/server/piyolog/text-export.ts`・`import.ts`、CLI `piyolog import`。`test/piyolog-text-export.test.ts`（架空のフィクスチャで各項目・メモの続き・日記・つないだファイル・エラー、取得の範囲より前だけ・再実行・出し直しの更新と削除・dry-run。矢印の向きを逆にすると落ちることを確認）。`npm test` 200件・`npm run check`・`npm run build`。実データ3か月分（2,602件）をローカルの一時DBに `dist/cli.js` で入れ、エクスポートの日ごとの合計と `daily_summary` を比べた：ミルク・おしっこ・うんちは全58日一致。授乳は11日で±1〜2分（テキストは分単位で、合計は秒で足しているため）。睡眠は1日だけ90分少ない（「寝る」が続いた区間をビューが unpaired として外すため）。2026-11-12 に本番へ取り込んだ（イメージ `e535bfd`）：フィードの範囲の始まり 2026-11-04T08:36Z より前の 2,258件を入れ、以降の 344件はフィード側を使った。2回目の `--dry-run` は新規・変更・削除とも 0。9/16〜11/3 の `daily_summary` はローカルでの結果と一致。`kcli.sh` に `stdinOnce: true` が無く、標準入力を渡すと時間切れになったので直した |
| 12 | テキストの取り込みで、フィードの欠けを補う | 完了 | `piyolog/import.ts`。`test/piyolog-text-export.test.ts`（取得の始まりより前は全部、補う範囲は同じ分・type のフィードの行の数を超えた分だけ、論理削除済みは数えない、今のフィードの範囲は入れない、再実行で変化なし。数の比較を `<` にする・論理削除の条件を外すと落ちることを確認）。`npm test` 200件・`npm run check`・`npm run build`。2026-11-12 に本番（イメージ `985607a`）で、補う範囲のフィードの行 269件がすべてテキストと突き合うことを確かめてから取り込んだ：11/7 に27件、11/10 に9件を補った。2回目の `--dry-run` は新規・変更・削除とも 0。`daily_summary` のミルク・睡眠・おしっこ・うんちはエクスポートの日ごとの合計と全58日で一致（授乳は分単位と秒単位の差だけ） |

### 自宅クラスタへのデプロイ：完了（2026-11-05）

手順は [runbooks/first-deploy.md](runbooks/first-deploy.md)。

- [x] 1〜2. Mac の道具、ノードの準備（コンテナランタイムの設定を直して全 Pod が Running に戻った）
- [x] 3. overlay の作成と StorageClass の確認。PVC `postgres-data` は Bound（10Gi）
- [x] 4〜5. GHCR の PAT、age の鍵と暗号化した Secret（`secrets.enc.yaml`、`ghcr-pull.enc.yaml`。すべて `sops:` 付きで、値は `ENC[...]`）
- [x] 6. `scripts/deploy.sh`（イメージ `cd2e71b`）
- [x] 7. 子どもを登録。`feed status`：`last_success_at` 2026-11-05T09:22Z、`last_error_code` なし、36件。`daily_summary` に 11/4・11/5 が出る

最初の数回は授乳の小数秒で poller が落ちた（単位10で修正）。フィードは24時間分あるので、欠けた記録はない。

## M2 ホーム画面＋パスキー＋Tailscale

| # | 単位 | 状態 | メモ |
|---|---|---|---|
| 1 | SvelteKit の導入 | 完了 | Kit 3.1 / Svelte 5 / adapter-node、TypeScript 6、Node 22.23.2（`.node-version`）。`npm run check`（svelte-check。M1 のコードとテストも対象になることを、わざと型エラーを入れて確認）、`npm test`（66件。`test/portal-healthz.test.ts` を追加）、`npm run build`（`build/` と `dist/`）。イメージで `node build` → `/healthz` が 200・`/` が表示、同じイメージで migrate → cli → poller が動くことをローカルDBで確認 |
| 2 | app スキーマ（users・passkeys・sessions・invites・auth_challenges） | 完了 | `drizzle/0003`（テーブル）・`0004`（権限）。`test/app-schema.test.ts`（portal はユーザーと招待を作れない、パスキーは決まった列だけ更新できる、セッションとチャレンジは削除できる、招待を消すとチャレンジも消える）。`npm test` 73件、`npm run check`、`npm test` 228件 |
| 4a | ホーム用のクエリ | 完了 | `domain/read/home.ts`・`alerts.ts`。`test/home-alerts.test.ts`（4.4 の各条件の境界：29/30分、6時間、3回連続、失効の10日前・当日、JST の日付）、`test/home-data.test.ts`（削除済み・未来の記録を使わない、memo を返さない、睡眠帯の切り詰めと睡眠中、今日の集計、子どもごとのアラート）。`npm test` 87件 |
| 3 | パスキー認証 | 完了 | `src/lib/server/auth/`、`src/routes/auth/`、`hooks.server.ts`、CLI `user add` / `invite`。テスト：`test/auth.test.ts`（ソフトウェア認証器で登録・ログインをライブラリの検証まで通す。招待の1回限り・期限・無効ユーザー、別オリジン、チャレンジの期限と使い回し、カウンタの巻き戻し、UV なし、無効化したパスキー、セッションの延長と期限、ログアウト）、`test/portal-auth-cli.test.ts`、`test/portal-healthz.test.ts`。わざと UV の検証を外すとテストが落ちることを確認。`npm test` 115件。`node build` に対して E2E（未ログインは 303 / API は 401、招待 → 登録 → ログイン状態、招待の再利用は 400、ログアウト → ログイン、別オリジンは 400、他サイトからのフォーム POST は 403、ログにトークンが出ない）。見つけた不具合：drizzle を通した sql では Date を渡す生の SQL が失敗する（portal は postgres() を直接使うようにし、`test/db.test.ts` に根拠のテストを追加） |
| 4b | ホーム画面 | 完了 | `src/routes/+page.*`、`src/lib/components/home/`、`src/lib/format.ts`、`src/lib/wake-lock.svelte.ts`。`test/format.test.ts`（経過時間・JST・月齢・ml）。`node build` にパスキーでログインして、実データ（睡眠中・失効前・バックアップ未実施）でホームが描画されることを確認。見た目は単位7で実機で確認する |
| 5 | PWA | 完了 | `static/manifest.webmanifest`、`static/icons/`（`scripts/icons.sh` で SVG から作成）、`app.html` のメタ、`src/service-worker.ts`（静的ファイルだけ。型は `tsconfig.service-worker.json` で別に検査）。`node build` で manifest・アイコン・SW が未ログインでも取得でき、正しい Content-Type で返ることを確認。ヘッドレスの Chrome でホームを幅 600 / 1180 で撮って確認（目盛りの重なりを直した）。ホーム画面への追加は単位7で実機で確認する |
| 6 | K8s（portal・Tailscale Ingress・NetworkPolicy） | 完了 | `deploy/k8s/base/baby-portal.yaml`、NetworkPolicy `baby-portal`、overlay の ConfigMap `baby-portal`（2026-11-06 に K8s の名前とラベルを portal から baby-portal に変更）（tailnet 名は overlays/home にだけ）、`deploy.sh` の rollout 待ち、`kcli.sh` に `PORTAL_ORIGIN`。kubeconform 15リソース。イメージを読み取り専用・portal ロールで動かし、プロキシと同じヘッダー（`X-Forwarded-Host` / `-Proto`、Host は Service 名）で同じ origin は 200、別 origin と http の origin は 403 を確認。`overlays/home` に `REPLACE_WITH_` が残っていると `deploy.sh` が止まることを確認。手順は [runbooks/tailscale.md](runbooks/tailscale.md) |
| 7 | 実機での確認 | 完了 | 2026-11-06：Tailscale 経由で開き、パスキーで登録・ログインできた（ユーザー1人、パスキー1つ）。ホーム画面への追加・全画面表示、iPad の「画面を消さない」、Tailscale を OFF にすると開けないこと、見た目を確認。2026-11-11：ユーザーの判断で完了とした。2人目の登録と端末の設定は、あとでユーザーが行う（`scripts/kcli.sh user add` → `invite`） |
| 8 | ぴよログの記録の一覧（`/piyolog`。取り込みの確認用） | 完了 | `domain/read/piyolog.ts`・`children.ts`（`resolveChild` を健康記録から移した）、`src/routes/piyolog/`、`src/lib/components/piyolog/`、`format.ts` に `eventLabel`・`eventValue`、設定画面からリンク。`test/piyolog-list.test.ts`（取り込み元・境界・記録の無い日・削除済み・絞り込み・前後の日・JST の境界・睡眠の状態・別の子ども）、`test/format.test.ts`。`npm test` 202件、`npm run check`。開発サーバーで架空のデータを入れ、セッションを DB に直接作って確認（パスキーのログインは通していない）：月の一覧・1日の記録・絞り込み・削除済みの表示、不正な月・日付・子どもは 404。ヘッドレス Chrome で幅 375 / 1180 を撮り、ヘッダーが折り返さないこと。2026-11-12 に本番へデプロイ（イメージ `26f13ef`。main の取り込みの範囲の変更に合わせ、「境界」を「フィードの始まり」にした）。portal の rollout と `/healthz` 200 を確認。実機での見た目とパスキーでのログインは未確認（ユーザーが確認する） |
| 9 | タイムライン（`/timeline`。ぴよログと健康記録を日ごとに） | 完了 | `domain/read/timeline.ts`、`src/routes/timeline/`、`src/lib/components/timeline/`（週の帯・健康記録の行）、`format.ts` に `TIMELINE_KINDS`、ヘッダーの「記録」。`test/timeline.test.ts`（JST の境界、週の帯の月〜日・範囲の外・健康記録の印、前後の日と週の寄せ方、健康記録の種類の順、薬の飲みはじめ・飲み終わり・同じ日、メモの日付が無いとき、分類の絞り込み、削除済み・別の子ども、記録の無い子ども）、`test/format.test.ts`。`npm test` 214件、`npm run check`。開発サーバーで架空のデータを入れ、セッションを DB に直接作って確認（パスキーのログインは通していない）：週の帯で日を移る・前の週、絞り込み、健康記録の行と「ぴよログの記録」のリンク。不正な `date`・`kind`・子ども、今日より後は 404。ヘッドレス Chrome で幅 375 / 1180 を撮り、帯が1行に収まりヘッダーが折り返さないこと。2026-11-12 に本番へデプロイ（イメージ `26f13ef`）。portal の rollout と `/healthz` 200 を確認。実機での見た目（週の帯・ヘッダー）は未確認（ユーザーが確認する） |
| 10 | ホームの「前回」をミルクと母乳に分ける | 完了 | `domain/read/home.ts`（`lastFormula`・`lastBreast`）、`ChildCard.svelte`、`format.ts` の `breastSides`。`test/home-data.test.ts`（それぞれの最新、削除済み・未来・搾母乳を使わない）、`test/format.test.ts`。`npm test` 228件・`npm run check`・`npm run build`。ヘッドレス Chrome で幅 375 / 1180 の表示を確認（幅 375 で「10時間23分前」が折り返さない）。本番へのデプロイはまだ |
| 11 | iOS で「画面を消さない」が効かない | 完了 | 開いたとき・画面が戻ったときの取り直しが、操作の直後でないため iOS で断られていた。`src/lib/wake-lock.svelte.ts`（断られたら次の `pointerdown`・`keydown` で取り直す、古い sentinel の `release` で新しいものを忘れない、取っている途中に二重に取らない）、ホームの「（画面に触れると有効）」。操作の直後でないと断る偽の `navigator.wakeLock` で、Svelte でコンパイルしたモジュールを動かして確認（開いたとき・戻ったときは断られ、触れると取れる、OFF・後片付けで解放）。直す前のコードでは触れても取れないことも確認。`npm run check`・`npm run build`・`npm test` 228件。2026-11-14 に本番へデプロイ（イメージ `386aa43`）。portal の rollout と `/healthz` 200、配信している JS に「画面に触れると有効」と `pointerdown` の待ち受けが入っていることを確認。実機（iPhone・iPad のホーム画面のアプリ）は未確認（ユーザーが確認する） |

## M5 バックアップ＋リストア確認（M2 と並行）

| # | 単位 | 状態 | メモ |
|---|---|---|---|
| 1 | バックアップ（system_status、イメージ、CronJob、ホームのアラート、リストアの確認スクリプト） | 完了 | `drizzle/0005`・`0006`、`docker/backup/`、`deploy/k8s/base/backup.yaml`、`scripts/restore-test.sh`。テスト：`app-schema`（backup だけが system_status を書ける）、`home-alerts`・`home-data`（バックアップのアラート）、`npm test` 90件。ローカルで E2E：一時DBに backup ロールで接続 → ローカルの restic リポジトリへ（日曜・1日の prune と check も）→ system_status が ok、パスワード違いで `failed at restic_init` → `restore-test.sh` で件数が一致し、コンテナが残らない。kubeconform 10リソース |
| 2 | 本番での確認（S3 に上がる） | 完了 | 2026-11-11：S3・IAM・`backup` Secret を用意し、`12144cb` をデプロイ。手で動かした1回目が成功し、`app.system_status` が ok（snapshot 582bb236、120 KiB）。別環境への復元の確認はしない（[decisions.md](decisions.md) 2026-11-11） |

## M3 チャット（読み取りツールのみ）

| # | 単位 | 状態 | メモ |
|---|---|---|---|
| 1 | チャットのテーブル（conversations・messages・api_usage・settings） | 完了 | `drizzle/0007`・`0008`。`test/app-schema.test.ts`（会話は題名と区分だけ更新、メッセージと利用量は追記だけ、メモは既定で渡さない）。`npm test` 122件 |
| 2 | 読み取りツール（piyolog） | 完了 | `src/lib/server/domain/read/tools.ts`、`domain/time.ts`。`test/chat-tools.test.ts`（7つのツールの出力、JST、削除済みを返さない、メモは設定が ON のときだけ、LIKE の特殊文字、期間の上限と入力の誤りを Claude に返す）。`npm test` 131件 |
| 3 | チャットのループ（モデルの振り分け・キャッシュ・利用量） | 完了 | `src/lib/server/chat/`（loop・store・router・pricing・prompt）。`test/chat-loop.test.ts`（台本どおりに返す偽の Claude で：ツール→回答、履歴と利用量の保存、thinking を含む履歴をそのまま渡す、相談用への切り替えと維持、振り替えは Sonnet だけ、ツールの入力の誤り、メモの設定、拒否、max_tokens で切れた tool_use を保存しない、8回の上限、他人の会話、文字数）。`npm test` 143件。eager_input_streaming は入力が短いので付けない（コメントに理由） |
| 4 | チャットの API（SSE）と画面 | 完了 | `src/routes/api/chat/`、`src/routes/chat/`、`src/lib/components/chat/ChatView.svelte`、`AppHeader.svelte`、`src/lib/sse.ts`、`chat/view.ts`、`portal/claude.ts`。テスト：`sse`・`chat-view`・`portal-healthz`（API キーとモデルの設定）。`npm test` 145件。`node build` の SDK の向き先を Anthropic の形式で返す偽のサーバーにして E2E：tool_use → 回答が SSE で届く、症状の語で Sonnet＋振り替えの beta ヘッダー＋`fallbacks: default` に切り替わって維持、履歴の保存と再表示（送信日時は出さない）、他人の会話は error / 404、不正な本文は 400、利用量の記録。サーバー側の描画で履歴が出ないのを見つけて直した（ヘッドレスの Chrome で確認） |
| 5 | 設定画面（メモを渡すか・今月の利用額） | 完了 | `src/routes/settings/`、`domain/read/settings.ts`、ヘッダーに「設定」。`test/settings.test.ts`（JST の月の境界、portal ロールで切り替えて押した人を残す、自分の有効なパスキーだけ）。`npm test` 148件。`node build` で ON への切り替えが 200、他サイトからのフォーム POST は 403 で設定が変わらないこと、画面をヘッドレスの Chrome で確認 |
| 6 | K8s（API キーの Secret・外向き 443） | 完了 | Deployment に `ANTHROPIC_API_KEY`（Secret `anthropic`、optional）、NetworkPolicy `baby-portal` に外向き 443、`secrets.example.yaml` に雛形。kubeconform 15リソース。手順は [runbooks/chat-setup.md](runbooks/chat-setup.md) |
| 7 | 実際の Claude での確認 | 完了 | 2026-11-08：API キーの Secret を追加し、ローカル（compose）で本物の API を使って動作を確認した。2026-11-11：`12144cb` をクラスタにデプロイし、ユーザーが [runbooks/chat-setup.md](runbooks/chat-setup.md) 4 を確認した |
| 8 | スマホで横にスクロールする | 完了 | 会話の一覧の長い題名で `/chat` の列が画面より広がっていた。`src/routes/chat/+page.svelte`・`[id]/+page.svelte` の列を `minmax(0, 1fr)` に。同じ CSS をヘッドレス Chrome の幅 375px で測り、長い題名で 545px → 375px になることを確認。`npm run check`、`npm test` 228件。2026-11-12 に本番へデプロイ（イメージ `bd83635`）。portal の rollout と `/healthz` 200、配信している CSS に `minmax(0, 1fr)` が入っていることを確認。実機での見た目は未確認（ユーザーが確認する） |

## M4 健康記録＋確認カード

| # | 単位 | 状態 | メモ |
|---|---|---|---|
| 1 | health のテーブルと書き込み | 完了 | `drizzle/0009`（テーブル）・`0010`（履歴は追記だけ）、`domain/health/kinds.ts`・`write.ts`。`test/health-write.test.ts`（版ごとの履歴と変更者、古い版での訂正・削除は VersionConflict で何も変わらない、削除済み・無い記録、フォームの文字列からの変換、必須・日付・選択肢・知らない項目・文字数、別の子ども・削除済みの参照、portal の権限、portal の接続でのドメイン関数）。`npm test` 158件。ぴよログの記録への参照（`related_event_ids` など）は列だけ作り、入力項目には入れていない |
| 2 | 健康記録の画面 | 完了 | `src/routes/health/`、`components/health/RecordForm.svelte`、`domain/health/read.ts`・`form.ts`・`page.ts`、ヘッダーに「健康」。`test/health-read.test.ts`（一覧の並び・削除済みと別の子どもを出さない、参照の選択肢と見出し、履歴の差分の日本語、フォームの値の変換と比較、項目ごとの理由）。`npm test` 164件。開発サーバーで E2E：パスキーでログイン → 追加（303）・不正な日付（400）・訂正・古い版での訂正（409）・変更なし（400）・薬から受診を参照・削除（詳細は「削除済み」と履歴、一覧から消える）・知らない種類（404）。ヘッドレス Chrome で「訂正する」→ 保存が `use:enhance` で動き、履歴に理由と差分が出ることを確認。狭い画面でヘッダーが折り返さないように直した。訂正の理由・版の入力は、項目（`visits.reason`）とぶつからないよう `_reason`・`_version` にした |
| 3 | 受診用サマリーとホームの薬 | 完了 | `domain/health/summary.ts`、`src/routes/health/summary/`、ホームのカードに「服薬中の薬」。`test/health-summary.test.ts`（区分ごとの条件・期間の境界の日・削除済み・別の子ども・並び、ホームのデータ）。`npm test` 166件。開発サーバーで画面を確認し、印刷のメディアでヘッダーとボタンが消え白地になることを確認 |
| 4 | 健康記録の読み取りツール | 完了 | `domain/health/tools.ts`（`READ_TOOLS` の最後に2つ）、システムプロンプトと設定画面の説明に健康記録のことを追加。`test/chat-tools.test.ts`（並び、プロフィールの区分と形、検索のテキスト・タグ・エスケープ・削除済み・別の子ども・メモの設定が OFF でも返る）、`test/chat-loop.test.ts`（cache_control が最後のツールに付く）。`npm test` 168件 |
| 5a | 提案と確認：テーブル・ツール・確定のドメイン | 完了 | `drizzle/0011`（`app.pending_records`）、`domain/health/propose.ts`・`pending.ts`、書き込みの関数をトランザクションの中でも使えるように（セーブポイント）、`chat/store.ts` の `toApiMessages`（知らせを次の発言に付ける）、ループでツールの実行と保存を1トランザクションに。`test/health-pending.test.ts`（提案の検証・子どもの解決・訂正の版、保存・修正して保存・取り消し・二重の確定・版の衝突・押した人・知らせ、履歴への知らせの付け方、ループの pending イベントと is_error）、`test/chat-loop.test.ts`（ツールの並びと required）。`npm test` 181件 |
| 5b | 提案と確認：API・確認カード・確認待ちの画面・プロンプト | 完了 | `domain/health/card.ts`・`pending-api.ts`、`/api/pending/[id]/confirm`・`cancel`、`components/health/PendingCard.svelte`、チャットの SSE `pending`（カードを引いてから順番どおりに送る）と履歴のカード、`/health/pending`、ホームと健康記録の一覧に「確認待ち◯件」、プリセット「受診を記録」、システムプロンプトの「健康記録の保存」。保存したあとのカードは、保存した版（修正したならその値）を出す。`test/health-card.test.ts`（カードの項目・訂正の今の値・修正して保存したあとの値、一覧と件数、履歴へのカード、API の状態コード）。`npm test` 187件、`npm run build`。開発サーバーと偽の Anthropic API で E2E：発言 → `pending` イベントでカード → ホームに確認待ち1件 → フォーム形式は 400 → 保存 200・二重の保存 409 → 次の発言の先頭に「[システム] …を保存しました」が付いて Claude に届く。ヘッドレス Chrome でカードの表示と、「修正」→ 値を変えて保存 → 修正した値で保存されることを確認 |
| 6 | 本番での確認 | 完了 | 2026-11-12：`516e705` をクラスタにデプロイ（migrate で 0009〜0011 を適用）。ユーザーが本番のチャットで受診を話し、確認カードから保存できたことを確認した |

## M6 MCP アダプタ

やらない（[decisions.md](decisions.md) 2026-11-11）。
