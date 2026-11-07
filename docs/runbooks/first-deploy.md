# 初回デプロイ（M1）

M1（ポーラー＋PostgreSQL）を自宅の K8s に初めてデプロイする手順。`<...>` は自分の値に置き換える。

- 「ノード」と書いたコマンドは K8s のマシンで実行する。それ以外は Mac のリポジトリ直下で実行する
- Namespace は `baby-portal`。PostgreSQL のデータは PVC `postgres-data`（回収ポリシーが Retain の StorageClass。design.md 7.1）
- 自宅の基盤に固有のコマンドと値は `docs/local/`（gitignore）に書く。この手順書には一般的なことだけを書く

## 1. Mac に道具を入れる

```sh
brew install kubectl sops age
```

## 2. ノード側の準備

ノードで次を確かめる（具体的なコマンドは使っている K8s による。`docs/local/` に控える）。

- クラスタ DNS が有効（NetworkPolicy が `k8s-app=kube-dns` のラベルを前提にしている）
- CNI が NetworkPolicy に対応していて、`kube-system` の Pod がすべて Running
- ノードと K8s の自動更新が深夜（日曜 03:00-05:00）に限られている
- kubeconfig を書き出して Mac に持っていく

```sh
# Mac
scp <ノード>:~/kubeconfig-home ~/.kube/config        # 既に ~/.kube/config がある場合は統合する
kubectl get nodes -o wide                            # 接続できること
kubectl get nodes -o jsonpath='{.items[*].status.nodeInfo.architecture}'; echo   # amd64 / arm64
```

## 3. overlay を作り、ストレージを確認する

自宅クラスタ用の overlay は gitignore されている。雛形からコピーする。

```sh
cp -R deploy/k8s/overlays/example deploy/k8s/overlays/home
kubectl get storageclass                    # RECLAIMPOLICY が Retain のものを選ぶ
SC=<StorageClass 名>
kubectl get storageclass $SC -o yaml        # parameters の fsType なども確認する
sed -i '' "s/REPLACE_WITH_STORAGE_CLASS/$SC/" deploy/k8s/overlays/home/postgres-pvc.yaml
kubectl kustomize deploy/k8s/overlays/home | grep storageClassName
```

PVC は手順 6 の `deploy.sh` が作る（10Gi）。ストレージ側に 10GB 以上の空きがあり、CSI ドライバの Pod が Running であることを確認する。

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
git add deploy/secrets       # overlays/home は gitignore なのでコミットされない
git commit -m "deploy: 暗号化したSecretを追加"
```

## 6. デプロイする

```sh
PLATFORM=linux/<手順2のアーキテクチャ> scripts/deploy.sh
```

ビルド → GHCR へ push → PVC・postgres → migrate Job（完了を待つ）→ poller の順に進む。最後に `deployed <tag>` と出れば成功。

PVC と PV を確認して、PV 名を `docs/local/` に控える。

```sh
kubectl -n baby-portal get pvc postgres-data       # STATUS が Bound
kubectl get pv $(kubectl -n baby-portal get pvc postgres-data -o jsonpath='{.spec.volumeName}') \
  -o custom-columns=NAME:.metadata.name,RECLAIM:.spec.persistentVolumeReclaimPolicy,SIZE:.spec.capacity.storage
```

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
| PVC が `Pending` | `kubectl -n baby-portal describe pvc postgres-data`、CSI ドライバのコントローラのログ、ストレージの空き容量 |
| postgres が `ContainerCreating` のまま | `kubectl -n baby-portal describe pod postgres-0`（ボリュームの接続エラー）、CSI ドライバのノード側のログ |
| すべての Pod が起動しない（`containerd-shim-runc-v1` が無い） | コンテナランタイムの設定に残った `io.containerd.runc.v1` を `runc.v2` にして K8s を再起動（design.md 7.6、手順は `docs/local/`） |
| `ImagePullBackOff` | `ghcr-pull` の Secret とトークンのスコープ（`read:packages`）、イメージのタグ |
| migrate がつながらない | `kubectl -n baby-portal logs job/migrate`、postgres が Ready か、NetworkPolicy のラベル |
| poller が `missing_url` | `piyolog-feeds` のキー名が `PIYOLOG_FEED_URL_FIRST` か |
| poller が `network_error` | クラスタ DNS と、443 番への外向き通信 |
| `feed_unavailable` | URLの誤り。フィードを作った直後なら数分待つ |
