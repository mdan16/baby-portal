# 初回デプロイ（M1）

M1（ポーラー＋PostgreSQL）を自宅の K8s に初めてデプロイする手順。`<...>` は自分の値に置き換える。

- 「ノード」と書いたコマンドは K8s のマシンで実行する。それ以外は Mac のリポジトリ直下で実行する
- Namespace は `baby-portal` を前提にしている。既存の PVC が別の Namespace にある場合は、手順 3 で書き換え、以降のコマンドでも `NAMESPACE=<ns>` を付ける

## 1. Mac に道具を入れる

```sh
brew install kubectl sops age
```

## 2. ノード側の準備

```sh
# ノード
kubectl get nodes
（クラスタ DNS を有効にする）                       # NetworkPolicy が k8s-app=kube-dns を前提にしている
kubectl get pods -n kube-system | grep <CNI>   # CNI（NetworkPolicy が効く CNI）が動いていること
（ノードの自動更新を日曜 03:00-05:00 に限る）       # OS の自動更新を深夜に限る
（kubeconfig を書き出す）> ~/kubeconfig-home                  # Mac に持っていく
```

```sh
# Mac
scp <ノード>:~/kubeconfig-home ~/.kube/config        # 既に ~/.kube/config がある場合は統合する
kubectl get nodes -o wide                                # 接続できること
kubectl get nodes -o jsonpath='{.items[*].status.nodeInfo.architecture}'; echo   # amd64 / arm64
```

## 3. 既存の PVC を確認する

```sh
kubectl get pvc -A
NS=<PVC の Namespace>; PVC=<PVC 名>
PV=$(kubectl -n $NS get pvc $PVC -o jsonpath='{.spec.volumeName}'); echo $PV

# 回収ポリシー：Delete なら Retain に変える（PVC を消してもデータが残るように）
kubectl get pv $PV -o jsonpath='{.spec.persistentVolumeReclaimPolicy}'; echo
kubectl patch pv $PV -p '{"spec":{"persistentVolumeReclaimPolicy":"Retain"}}'

# 他の Pod が使っていないこと（何も出なければよい）
kubectl -n $NS get pods -o jsonpath='{range .items[*]}{.metadata.name}{" "}{.spec.volumes[*].persistentVolumeClaim.claimName}{"\n"}{end}' | grep -w $PVC

# 中身が空であること（hostpath の実体のパスを確認して、ノードで見る）
kubectl get pv $PV -o jsonpath='{.spec.hostPath.path}{.spec.local.path}'; echo
```

```sh
# ノード（上で出たパス）
sudo ls -la <パス>
```

確認した値を overlay に書く。

```sh
sed -i '' "s/REPLACE_WITH_EXISTING_PVC/$PVC/; s/^namespace: baby-portal/namespace: $NS/" deploy/k8s/overlays/home/kustomization.yaml
git diff deploy/k8s/overlays/home/kustomization.yaml
```

Namespace が `baby-portal` 以外なら、`deploy/secrets/secrets.example.yaml` の `namespace:` も同じ値にする。

## 4. GHCR のトークンを作る

GitHub → Settings → Developer settings → Personal access tokens → **Tokens (classic)** で2つ作る。

| 用途 | スコープ | 置き場所 |
|---|---|---|
| push（Mac） | `write:packages` | パスワードマネージャー。`podman login` でだけ使う |
| pull（クラスタ） | `read:packages` のみ | 手順 5 で暗号化した Secret にする |

```sh
read -s GHCR_PUSH_TOKEN   # 入力は表示されない
echo "$GHCR_PUSH_TOKEN" | podman login ghcr.io -u mdan16 --password-stdin
unset GHCR_PUSH_TOKEN
```

## 5. Secret を作る（SOPS + age）

```sh
mkdir -p ~/.config/sops/age
age-keygen -o ~/.config/sops/age/keys.txt     # 表示される公開鍵（age1...）を控える
export SOPS_AGE_KEY_FILE=~/.config/sops/age/keys.txt   # ~/.zshrc にも書いておく
```

**`keys.txt` の中身をパスワードマネージャーに保管する**（なくすと Secret を復号できない）。

```sh
cd deploy/secrets
sed -i '' "s/age1REPLACE_WITH_YOUR_PUBLIC_KEY/<age1...>/" .sops.yaml

# 先にダミー値のまま暗号化し、sops のエディタで本当の値を入れる（平文をディスクに残さない）
cp secrets.example.yaml secrets.enc.yaml
sops -e -i secrets.enc.yaml
openssl rand -hex 24      # 4回実行し、password / POLLER / PORTAL / BACKUP に使う
sops secrets.enc.yaml     # エディタが開く。REPLACE_ME を置き換えて保存する（保存すると再び暗号化される）
```

フィードURLは、ぴよログアプリでデータフィード（期間 `24h`、期限 90日）を作って取得し、`PIYOLOG_FEED_URL_FIRST` に入れる。発行日を控えておく。

GHCR の pull 用 Secret：

```sh
read -s GHCR_PULL_TOKEN
kubectl create secret docker-registry ghcr-pull -n baby-portal \
  --docker-server=ghcr.io --docker-username=mdan16 --docker-password="$GHCR_PULL_TOKEN" \
  --dry-run=client -o yaml > ghcr-pull.enc.yaml
unset GHCR_PULL_TOKEN
sops -e -i ghcr-pull.enc.yaml
```

適用してコミットする。

```sh
kubectl get namespace baby-portal || kubectl create namespace baby-portal
sops -d secrets.enc.yaml | kubectl apply -f -
sops -d ghcr-pull.enc.yaml | kubectl apply -f -
grep -L 'sops:' *.enc.yaml    # 何も出なければ、すべて暗号化されている
cd ../..
git add deploy/secrets deploy/k8s/overlays/home
git commit -m "deploy: 自宅クラスタの設定と暗号化したSecretを追加"
```

## 6. デプロイする

```sh
PLATFORM=linux/<手順2のアーキテクチャ> scripts/deploy.sh
```

ビルド → GHCR へ push → postgres → migrate Job（完了を待つ）→ poller の順に進む。最後に `deployed <tag>` と出れば成功。

- Apple Silicon の Mac で `linux/amd64` をビルドするとエミュレーションになるので、時間がかかる
- 初回の push のあと、GitHub の Packages で `baby-portal` が **Private** になっていることを確認する

## 7. 子どもを登録して、取得を確認する

```sh
scripts/kcli.sh child add --slug first --name <表示名> [--birth-date YYYY-MM-DD]
scripts/kcli.sh feed rotated --child first --issued-at <フィードの発行日 YYYY-MM-DD>

# 2〜4分待つ
kubectl -n baby-portal get cronjob,jobs
kubectl -n baby-portal logs job/$(kubectl -n baby-portal get jobs -l app.kubernetes.io/name=poller \
  --sort-by=.metadata.creationTimestamp -o jsonpath='{.items[-1:].metadata.name}')
scripts/kcli.sh feed status      # last_success_at が更新され、last_error_code が空であること
```

うまくいかないとき：

| 症状 | 確認すること |
|---|---|
| `ImagePullBackOff` | `ghcr-pull` の Secret とトークンのスコープ（`read:packages`）、イメージのタグ |
| migrate がつながらない | `kubectl -n baby-portal logs job/migrate`、postgres が Ready か、NetworkPolicy のラベル |
| poller が `missing_url` | `piyolog-feeds` のキー名が `PIYOLOG_FEED_URL_FIRST` か |
| poller が `network_error` | DNS（`（クラスタ DNS を有効にする）`）と、443 番への外向き通信 |
| `feed_unavailable` | URLの誤り。フィードを作った直後なら数分待つ |
