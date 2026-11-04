# ぴよログ フィードURLの差し替え

無料プランのURLは90日で失効する。ホーム画面に「◯日後に失効」または「再発行が必要」が出たら、この手順で差し替える。

> 骨組み。M1 で実際に行って書き足す。

## 1. 新しいURLを発行する

1. ぴよログアプリでフィードを新しく作る（管理者権限が必要）。無料プランは1アカウント1フィードなので、**古いフィードの失効を待つか、取り消してから**作る
2. 期間 `24h`、有効期限 90日

> 古いフィードを取り消してから新しいURLを入れるまでの間は、データが取れない。24時間以内に済ませる。

## 2. Secret を更新する

```sh
sops deploy/secrets/piyolog-feeds.enc.yaml   # <slug> の値を新しいURLにする
sops -d deploy/secrets/piyolog-feeds.enc.yaml | kubectl apply -f -
```

URLをシェルの履歴・チャット・メモに残さない。

## 3. 発行日を記録する

```sh
kubectl -n baby-portal exec deploy/portal -- node build/cli.js feed rotated --child <slug> --issued-at YYYY-MM-DD
```

`feed_state.url_issued_at` が更新され、`consecutive_failures` と `next_allowed_at` がリセットされる。

## 4. 確認する

- 次の poller の実行（最長2分）の後、ホーム画面の「最終取得」が更新されていること
- 作成直後は404が一時的に返ることがある。数分待っても直らなければURLを確認する
