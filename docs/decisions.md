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

## 6. K8s：K8s

- ~~hostpathを使う前提にする~~ → NAS の ネットワーク（下の「実装中の決定」2026-11-05）。イメージのレジストリは GHCR（同 2026-11-04）
- StorageClass はクラスタごとの値なので、PVC は kustomize の overlay に置く

## 7. 追加データ：当面なし

- 写真・書類は保存しない。必要になったらテーブルとオブジェクトの保存先を追加する

## 8. モデル：日常 Haiku 5.5 / 相談 Sonnet 5.5

- サーバー側で自動で振り分け、画面にはモデル名を出さない
- 振り分けの規則は [design.md](design.md#6-チャット) を参照。モデルIDは環境変数にする

## 9. MCPアダプタ：M6（任意）で後回し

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

## 2026-11-05 PVC は既存のものが無かったため、NAS（Retain）で新しく作る

- 決定事項は「既存のPVCを PostgreSQL の StatefulSet で使う」。クラスタ（ノード）を確認すると PV・PVC が1つも無かった。hostpathも無効で、StorageClass は CSI ドライバ の2つだけだった
- ユーザーの判断で、`REPLACE_WITH_STORAGE_CLASS`（回収ポリシー Retain）で PVC `postgres-data` を新しく作り、それを StatefulSet で使う。「StatefulSet ＋ 単独の PVC」という形は決定事項のまま
- 選ばなかった案：hostpath（NAS に依存しないが、ノード のディスクが壊れるとバックアップからの復元になる）、`Delete の StorageClass`（回収ポリシー Delete で、PVC を消すとデータも消える）
- 影響：NAS が止まると DB も止まる。ノード と NAS の間は ネットワーク（LAN 内）。バックアップ（restic → S3）は変わらず必須
- 同じ確認の中で、K8s 1.35（containerd 2.1）に上げたあと全 Pod が起動しない障害があった。原因は古い containerd 設定に残っていた `io.containerd.runc.v1`。`runc.v2` に直して復旧した（design.md 7.6）
