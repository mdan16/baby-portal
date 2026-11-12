# 決定記録

叩き（要件・設計メモ）の「未決事項」1〜10 について、2026-11-04 にユーザーと確認して決めた内容と理由。

## 1. 言語・フレームワーク：SvelteKit（adapter-node）＋ Drizzle ORM

- 画面・API・SSE・ドメイン層を1つのNodeプロセスにまとめられ、Deploymentが1つで済む
- ポーラー・CLI・（将来の）MCPアダプタも同じTSで書き、ドメイン関数とDBスキーマを共有する
- Drizzle はSQLに近く、ビューやロール・GRANTを素のSQLマイグレーションで並べやすい

## 2. 入口：常に Tailscale（Kubernetes Operator の Ingress）

- 「自宅ではLAN、外ではTailscale」という要望があった。パスキーはHTTPSかつ同じドメイン（RP ID）が必要なので、LANとtailnetでURLを分けるとパスキーを二重に登録することになる
- 端末のTailscaleを常時ONにすれば、自宅ではTailscaleがLAN内の直接経路を自動で選ぶ。通信は実質LAN内で、URLは `*.ts.net` の1つだけ、証明書の管理も要らない
- 不採用：独自ドメイン＋Split DNS＋Let's Encrypt DNS-01。ドメイン取得と外向き通信（ACME/DNS API）が増える

## 3. 認証：パスキー（WebAuthn）

- iCloudキーチェーンで iPhone/iPad/Mac に同期され、パスワード管理が要らない
- 新規登録は無効。`cli invite` で一回限りの招待リンク（24時間有効）を発行し、そこからだけ登録できる。端末を追加するときも同じ
- Tailscale（ネットワーク）とパスキー（アプリ）の二段構えにする

## 4. フィード：無料プラン

- `24h` のみ、有効期限90日、1アカウント1フィード
- 影響と対策：
  - ポーラーが24時間止まるとデータが欠ける → 2分間隔で取得し、最終成功からの経過時間をホームのバナーで警告する
  - 90日で失効する → 発行日をDBに記録し、80日で警告する。差し替え手順は [runbooks/feed-rotation.md](runbooks/feed-rotation.md)
  - 子どもが2人になると無料プランでは足りない → `children` テーブルと子どもごとのフィード設定でN人に対応できる作りにしておく
- 期間は設定値にしておき、プレミアムに移ったら `7d` などに変えるだけで済むようにする

## 5. バックアップ先：AWS S3（restic で暗号化）

- 自宅と別の場所に置ける。バージョニングとIAMの権限で、キーが漏れても過去の版を消されないようにする
- 外向き通信の許可先に S3 が増える。非機能要件を更新した

## 6. K8s：自宅の単一ノードの K8s

- 使うディストリビューションは公開しない（下の「実装中の決定」2026-11-05 の「自宅の基盤の情報」）。マニフェストは標準の Kubernetes の機能だけで書く
- ストレージは Retain の StorageClass で作る PVC（同 2026-11-05）。イメージのレジストリは GHCR（同 2026-11-04）
- StorageClass はクラスタごとの値なので、PVC は kustomize の overlay に置く

## 7. 追加データ：当面なし

- 写真・書類は保存しない。必要になったらテーブルとオブジェクトの保存先を追加する

## 8. モデル：日常 Haiku 5.5 / 相談 Sonnet 5.5

- サーバー側で自動で振り分け、画面にはモデル名を出さない
- 振り分けの規則は [design.md](design.md#6-チャット) を参照。モデルIDは環境変数にする

## 9. MCPアダプタ：M6（任意）で後回し

- 2026-11-11：やらないことにした（下の「実装中の決定」）

- 作る場合は、同じドメイン関数を薄くラップし、読み取り系だけから始める

## 10. 月齢：子どもごとに誕生日を設定値として持つ

- フィードに誕生日は含まれないため、設定画面で入力する（任意）。未設定なら月齢を表示しない

---

# 実装中の決定

## 2026-11-04 パッケージマネージャは npm、ローカルDBはスクリプトで起動

- 開発機に pnpm と docker が無く、podman はある。依存を増やさないため、npm と、`postgres:18` をコンテナで起動するスクリプト（podman / docker 両対応）にした。compose.yaml は使わない
- テストは PGlite などの代用品ではなく実物の PostgreSQL 18 に対して行う（ビュー・ウィンドウ関数・ロールの GRANT を本番と同じ条件で確かめるため）
- SvelteKit の導入は M2 に回す。M1 は画面を持たないため

## 2026-11-04 イメージのレジストリは GitHub Container Registry（GHCR）

- ユーザーの指定。当初は ノード上のローカルレジストリ（HTTP・認証なし）を想定していた
- 良い点：TLS と認証があり、LAN 内の他の機器から push・取得されない。ノードを作り直してもイメージが残る
- 対応：パッケージは非公開にし、クラスタには `read:packages` だけの PAT を `ghcr-pull` Secret として渡す。push 用の PAT（`write:packages`）は Mac だけに置く
- 外向き通信：ノードが ghcr.io からイメージを取得する。アプリの外向き通信（ぴよログ・Claude API・S3）とは別の、インフラの通信として扱う
- 今はビルドと push を Mac から行う。GitHub Actions でのビルドは、必要になったら検討する

## 2026-11-05 PVC は既存のものが無かったため、Retain の StorageClass で新しく作る

- 決定事項は「既存のPVCを PostgreSQL の StatefulSet で使う」。クラスタを確認すると PV・PVC が1つも無かった
- ユーザーの判断で、回収ポリシーが Retain の StorageClass で PVC `postgres-data` を新しく作り、それを StatefulSet で使う。「StatefulSet ＋ 単独の PVC」という形は決定事項のまま
- 選ばなかった案：ノードのローカルディスク（ノードのディスクが壊れるとバックアップからの復元になる）、回収ポリシーが Delete の StorageClass（PVC を消すとデータも消える）
- バックアップ（restic → S3）は変わらず必須
- 同じ確認の中で、K8s を上げたあと全 Pod が起動しない障害があった。原因はコンテナランタイムの古い設定に残っていた `io.containerd.runc.v1`（containerd 2 で削除された）。`runc.v2` に直して復旧した（design.md 7.6）

## 2026-11-05 自宅の基盤の情報はコミットしない

- ユーザーの指定。リポジトリを公開したときに、自宅のサーバー構成が分かってしまうため
- 対象と置き場所は `CLAUDE.md` の「自宅の基盤の情報はコミットしない」。K8s の実際の値は gitignore した `deploy/k8s/overlays/home/`、メモは `docs/local/` に置く
- push 前だった `m1` の履歴も書き換えて、これまでのコミットから固有名詞を消した

## 2026-11-05 SvelteKit 3 を使い、TypeScript を 6 に、Node を 22.17 以上にする

- M2 の時点の最新は SvelteKit 3.1（2026-10 リリース）。設計時に想定していた 2 系から、設定の置き場所（`svelte.config.js` → `vite.config.ts`）と `$lib`（→ `#lib`）が変わっている。新しく始めるので 3 系にする
- SvelteKit 3 と svelte-check は TypeScript 6 を前提にしている（peerDependencies が `^6`）。TypeScript 7 は Go に移植された版で、svelte-check が使う JS の API が無いため、6 に下げる。M1 のコードは 7 固有の機能を使っていない
- SvelteKit 3 は Node 22.17 以上が必要。開発機の Node（22.14）を nodenv で 22.23.2 に上げ、`.node-version` で固定する。イメージの `node:22-slim` は 22.23 なので変えない

## 2026-11-06 tailnet 上のホスト名は baby-portal

- ユーザーの指定。URL は `https://baby-portal.<tailnet>.ts.net`（当初は `portal`）。tailnet の中で、何のポータルかが名前で分かるようにする
- パスキーの RP ID はこのホスト名になるので、後から変えると登録済みのパスキーが使えなくなる。変更したのは初回のデプロイ前で、登録済みのパスキーはない
- K8s の中の名前とラベル（Deployment・Service・Ingress・ConfigMap・NetworkPolicy、`app.kubernetes.io/name`）も `baby-portal` にそろえる（ユーザーの指定）。DB のロール名 `portal`、環境変数名 `PORTAL_*`、コードの `src/lib/server/portal/` は K8s の名前ではないので変えない

## 2026-11-07 ローカルの一括起動に compose.yaml を使う

- 2026-11-04 に「compose.yaml は使わない」としたが、ユーザーの希望で、DB とポータルを1コマンドで起動できるようにする（設計は design.md 2.1.1）
- podman の compose（外部の docker-compose を呼ぶ）でも docker でも動く書き方にする
- テストの DB は `scripts/dev-db.sh` のまま。テストが一時DBを作り消しするので、開発で触るデータとは分けておく

## 2026-11-11 M2・M3 を完了にし、復元の確認と M6 はやらない

ユーザーの判断。

- M2：2人目（妻）の登録と端末の設定は終わっていないが、完了とする。あとでユーザーが `scripts/kcli.sh` で行う
- M3：本番にデプロイし、ユーザーが本物の API で確認して完了
- M5：バックアップは本番で毎日動いている（1回目の成功を確認）。別の環境に戻す確認（当初の完了条件）は行わない。月1回の確認も、自動の確認 Job も作らない
  - 影響：バックアップから本当に戻せるかは確かめていない。restic のパスワードの保管違いや、ダンプの不備があっても、戻すときまで気づけない。`scripts/restore-test.sh` と runbook は、必要になったときのために残す
  - 「M5 は M4 より前に行う」は、バックアップが動いていることをもって満たしたとし、M4 に進む
- M6（MCP アダプタ）：作らない。`domain/` を画面とチャットで共有する構成はそのまま

## 2026-11-12 M4 の設計の変更

- 健康プロフィールを会話の開始時に system に入れる案（`profile_snapshot`）はやめ、Claude が `get_health_profile` を呼ぶ。system を全会話で同じにするとキャッシュが会話をまたいで効く。会話の途中で確認カードから保存した記録も、次に呼べば反映される
- `propose_condition_status` は作らない。状態の変更（治療中 → 治った など）は `propose_correction` の1つで扱い、ツールの数を減らす
- `search_history` は `search_health`（健康記録だけ）にする。ぴよログのメモは M3 の `search_memo` があり、`share_memo_with_ai` の扱いも別なので混ぜない
- タイムライン（`/timeline`）は M4 の完了条件に入っていないので、M4 では作らない
- `recorded_by` は最初に記録した人とし、版ごとの変更者は `record_revisions.changed_by` に残す

## 2026-11-12 確認待ちの記録は夫婦で共有する

- 健康記録は夫婦で共有なので、チャットで提案された確認待ちの記録も、どちらでも保存・取り消しできるようにする（`/health/pending`）。会話そのものは各自のままで、確認待ちの一覧から会話へはリンクしない
- 確定の結果は、提案した会話に `event` のメッセージとして残し、次の発言で Claude に伝える

