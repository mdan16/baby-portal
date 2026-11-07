# チャットの設定（M3）

portal のチャットで Claude を使えるようにする。設計は [design.md](../design.md) 6.0.3〜6.0.6。

## 1. API キーと月の上限（Anthropic Console）

1. https://platform.claude.com/ にログインする
2. **Workspaces** で、このポータル用のワークスペースを作る（例：`baby-portal`）。**Limits** で月の上限（spend limit）を設定する。目安は月 $5〜10（日常は Haiku 5.5、相談は Sonnet 5.5。1回のやりとりはおおよそ 0.1〜数円）
3. そのワークスペースで **API keys → Create key** を押し、キーを控える（一度しか表示されない）

上限に達すると、チャットは「Claude に接続できませんでした」になる。ほかの画面は動く。

## 2. Secret に入れる

```sh
cd deploy/secrets
sops secrets.enc.yaml
```

エディタで、`secrets.example.yaml` の `anthropic` の部分を末尾に足して、`api_key` にキーを入れる。

```yaml
---
apiVersion: v1
kind: Secret
metadata:
  name: anthropic
  namespace: baby-portal
stringData:
  api_key: <キー>
```

```sh
sops -d secrets.enc.yaml | kubectl apply -f -
grep -L 'sops:' *.enc.yaml     # 何も出なければ暗号化されている
cd ../..
git add deploy/secrets/secrets.enc.yaml && git commit -m "deploy: Anthropic の API キーを追加"
```

## 3. デプロイする

```sh
PLATFORM=linux/amd64 scripts/deploy.sh
```

Secret をあとから入れた・変えたときは、portal を作り直して読み込ませる。

```sh
kubectl -n baby-portal rollout restart deployment/baby-portal
```

## 4. 確かめる（M3 の完了条件）

- [ ] 「チャット」→「今日のまとめ」で、今日の授乳・ミルク・おむつ・睡眠を、ぴよログのデータを根拠に答える
- [ ] 「今週の睡眠」で、日ごとの睡眠の合計と傾向を答える
- [ ] 「熱が少しあります」のような相談に、診断をせず、#8000 などの相談先を案内する
- [ ] 会話の一覧から前の会話を開いて続けられる。奥さんのアカウントからは、自分の会話だけが見える
- [ ] 設定画面の「今月の利用額」が増える。Console の Usage とおおよそ合う

うまくいかないとき：

| 症状 | 確認すること |
|---|---|
| 「チャットは準備中です」 | Secret `anthropic` があるか、portal を作り直したか（3） |
| 「Claude に接続できませんでした」 | `kubectl -n baby-portal logs deploy/baby-portal` の `anthropic api error` の `status`。401 はキーの誤り、429 は上限か混雑、外へつながらないときは NetworkPolicy の 443 |
| メモの内容を踏まえない | 設定画面で「メモを渡す」が ON か（既定は OFF） |
