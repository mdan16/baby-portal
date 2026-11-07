# Tailscale Operator の導入と portal の公開（M2）

portal を tailnet の中だけに `https://baby-portal.<tailnet>.ts.net` として出す。設計は [design.md](../design.md) 7.3 / 7.3.1。

Tailscale の手順は公式の「Install the Tailscale Kubernetes Operator」（2026-06 時点）に沿っている。画面の名前などが変わっていたら公式を優先する：https://tailscale.com/kb/1236/kubernetes-operator

## 1. tailnet の設定（管理画面）

1. **DNS** → MagicDNS を有効にする。**HTTPS Certificates** を有効にする（Ingress の証明書に使う）
2. tailnet 名（`xxxx.ts.net`）を控える。パスキーの RP ID になるので、**後から変えない**
3. **Access controls** のポリシーに、タグと portal への通信を足す

```jsonc
"tagOwners": {
  "tag:k8s-operator": [],
  "tag:k8s": ["tag:k8s-operator"]
},
"grants": [
  // 家族（tailnet のメンバー）から portal の 443 番だけ
  { "src": ["autogroup:member"], "dst": ["tag:k8s"], "ip": ["tcp:443"] }
]
```

既に `grants` や `acls` がある場合は、そこに足す（すべて許可するルールがあるなら、portal には届く）。

## 2. Operator 用の認証情報を作る

**Settings → Trust credentials → + Credential**（OAuth client）で作る。

- スコープ：`General / Services`、`Devices / Core`、`Keys / Auth Keys` を Write
- タグ：`tag:k8s-operator`

Client ID と Client secret を控える（secret は一度しか表示されない）。

## 3. Operator を入れる

```sh
helm repo add tailscale https://pkgs.tailscale.com/helmcharts
helm repo update
read -r TS_CLIENT_ID; read -rs TS_CLIENT_SECRET
helm upgrade --install tailscale-operator tailscale/tailscale-operator \
  --namespace=tailscale --create-namespace \
  --set-string oauth.clientId="$TS_CLIENT_ID" \
  --set-string oauth.clientSecret="$TS_CLIENT_SECRET" \
  --wait
unset TS_CLIENT_ID TS_CLIENT_SECRET
kubectl -n tailscale get pods
```

管理画面の **Machines** に `tailscale-operator`（`tag:k8s-operator`）が出れば成功。

## 4. portal の設定を書いてデプロイする

`deploy/k8s/overlays/home/baby-portal-config.yaml`（gitignore。コミットしない）の `REPLACE_WITH_TAILNET` を、1 で控えた tailnet 名にする。

```sh
sed -i '' 's/REPLACE_WITH_TAILNET/<tailnet 名の xxxx の部分>/' deploy/k8s/overlays/home/baby-portal-config.yaml
grep PORTAL_ORIGIN deploy/k8s/overlays/home/baby-portal-config.yaml   # https://baby-portal.xxxx.ts.net
PLATFORM=linux/amd64 scripts/deploy.sh
kubectl -n baby-portal get ingress baby-portal        # ADDRESS に baby-portal.xxxx.ts.net が出る（数分かかる）
kubectl get pods -A | grep -i portal         # portal 用のプロキシの Pod（名前に portal を含む）が tailscale の Namespace にあること
```

プロキシの Pod が `tailscale` 以外の Namespace にいたら、`deploy/k8s/base/networkpolicy.yaml` の baby-portal の ingress をその Namespace に合わせる。

## 5. ユーザーを作って招待する

```sh
scripts/kcli.sh user add --name papa --display-name パパ
scripts/kcli.sh user add --name mama --display-name ママ
scripts/kcli.sh invite --user papa    # https://baby-portal.xxxx.ts.net/auth/invite/... が出る（24時間、1回限り）
scripts/kcli.sh invite --user mama
```

招待の URL は、本人の端末で開く（AirDrop やメッセージで送ってよい。1回使うと無効になる）。端末ごとにパスキーを登録する。iCloud キーチェーンのパスキーは同じ Apple ID の端末で共有されるので、iPhone で登録すれば同じ Apple ID の iPad・Mac でもログインできる。共有されない端末には、もう一度招待を発行する。

## 6. 確かめる（M2 の完了条件）

- [ ] iPhone・iPad・Mac で、Tailscale を ON にして `https://baby-portal.xxxx.ts.net` を開くと、ログイン画面が出る
- [ ] 招待からパスキーを登録すると、ホーム画面が出る。ログアウト → 「パスキーでログイン」で戻れる
- [ ] iPhone の Safari で「ホーム画面に追加」して、全画面で開ける
- [ ] iPad で「画面を消さない」を ON にすると、画面が消えない（iPadOS の自動ロックも「なし」にしておく）
- [ ] Tailscale を OFF にすると開けない
- [ ] ホーム画面の「最終取得」が2分ごとに進む

うまくいかないとき：

| 症状 | 確認すること |
|---|---|
| Ingress の ADDRESS が出ない | `kubectl -n tailscale logs deploy/operator`。HTTPS Certificates と ACL の tagOwners |
| 開けない（タイムアウト） | ACL の grants、端末の Tailscale が ON か、NetworkPolicy の Namespace（4 の最後） |
| ログイン・登録で「うまくいきませんでした」、ログに `Cross-site POST form submissions are forbidden` | プロキシが元のホスト名を渡していない。`kubectl -n baby-portal logs deploy/baby-portal` を見て、`deploy/k8s/base/baby-portal.yaml` の `HOST_HEADER` / `PROTOCOL_HEADER` を外して試す（Host ヘッダーがそのまま届く場合はそれで動く） |
| 登録で `verification_failed` | `PORTAL_ORIGIN` が実際の URL と完全に同じか（`https://`、末尾の `/` なし） |
| 招待の画面で「使えません」 | 期限（24時間）切れか使用済み。`kcli.sh invite` でもう一度発行する |
