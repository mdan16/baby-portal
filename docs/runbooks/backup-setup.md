# バックアップの初回設定（M5）

AWS S3 にバケットとバックアップ専用の IAM ユーザーを作り、`backup` Secret を入れて、1回目のバックアップと復元を確かめる。設計は [design.md](../design.md) 8 章。

`<...>` は自分の値に置き換える。AWS の操作は管理者の権限で行う（AWS CLI：`brew install awscli`、`aws configure`）。

## 1. バケットを作る

```sh
BUCKET=<世界で一意の名前。例：baby-portal-backup-<ランダムな英数字>>
REGION=ap-northeast-1
aws s3api create-bucket --bucket $BUCKET --region $REGION \
  --create-bucket-configuration LocationConstraint=$REGION
aws s3api put-public-access-block --bucket $BUCKET --public-access-block-configuration \
  BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true
aws s3api put-bucket-versioning --bucket $BUCKET --versioning-configuration Status=Enabled
aws s3api put-bucket-encryption --bucket $BUCKET --server-side-encryption-configuration \
  '{"Rules":[{"ApplyServerSideEncryptionByDefault":{"SSEAlgorithm":"AES256"}}]}'
aws s3api put-bucket-lifecycle-configuration --bucket $BUCKET --lifecycle-configuration \
  '{"Rules":[{"ID":"expire-old-versions","Status":"Enabled","Filter":{},"NoncurrentVersionExpiration":{"NoncurrentDays":90}}]}'
```

## 2. バックアップ専用の IAM ユーザーを作る

過去の版を消す権限（`s3:DeleteObjectVersion`）とバケットの設定を変える権限は付けない。キーが漏れても、バージョニングで過去の版が残る。

```sh
aws iam create-user --user-name baby-portal-backup
aws iam put-user-policy --user-name baby-portal-backup --policy-name baby-portal-backup --policy-document "{
  \"Version\": \"2012-10-17\",
  \"Statement\": [
    {\"Effect\": \"Allow\", \"Action\": [\"s3:ListBucket\", \"s3:GetBucketLocation\"], \"Resource\": \"arn:aws:s3:::$BUCKET\"},
    {\"Effect\": \"Allow\", \"Action\": [\"s3:GetObject\", \"s3:PutObject\", \"s3:DeleteObject\"], \"Resource\": \"arn:aws:s3:::$BUCKET/*\"}
  ]
}"
aws iam create-access-key --user-name baby-portal-backup   # AccessKeyId と SecretAccessKey を控える（画面に一度だけ出る）
```

## 3. restic のパスワードを作って保管する

```sh
openssl rand -base64 32
```

**パスワードマネージャーに保管する**（Secret とは別に。無くすとバックアップを復元できない）。

## 4. Secret に入れる

```sh
cd deploy/secrets
sops secrets.enc.yaml
```

エディタで、`secrets.example.yaml` の `backup` の部分を末尾に足して、値を入れる。

```yaml
---
apiVersion: v1
kind: Secret
metadata:
  name: backup
  namespace: baby-portal
stringData:
  RESTIC_PASSWORD: <3 のパスワード>
  RESTIC_REPOSITORY: s3:s3.ap-northeast-1.amazonaws.com/<BUCKET>
  AWS_ACCESS_KEY_ID: <2 の AccessKeyId>
  AWS_SECRET_ACCESS_KEY: <2 の SecretAccessKey>
```

```sh
sops -d secrets.enc.yaml | kubectl apply -f -
grep -L 'sops:' *.enc.yaml     # 何も出なければ暗号化されている
cd ../..
git add deploy/secrets/secrets.enc.yaml && git commit -m "deploy: バックアップの Secret を追加"
```

## 5. デプロイして、1回目を手で動かす

```sh
PLATFORM=linux/amd64 scripts/deploy.sh          # backup の CronJob とイメージも入る
kubectl -n baby-portal create job --from=cronjob/backup backup-first
kubectl -n baby-portal wait --for=condition=complete job/backup-first --timeout=600s
kubectl -n baby-portal logs job/backup-first | tail -3   # 「backup ok: snapshot ...」
kubectl -n baby-portal exec postgres-0 -- psql -U app_owner -d babyportal -c "select * from app.system_status"
kubectl -n baby-portal delete job backup-first
```

初回は restic のリポジトリを作る（`restic init`）。2回目からはスナップショットが増えていく。

## 6. 戻せることを確かめる（M5 の完了条件）

```sh
export RESTIC_REPOSITORY=s3:s3.ap-northeast-1.amazonaws.com/$BUCKET
read -s RESTIC_PASSWORD; export RESTIC_PASSWORD
read -s AWS_ACCESS_KEY_ID; export AWS_ACCESS_KEY_ID
read -s AWS_SECRET_ACCESS_KEY; export AWS_SECRET_ACCESS_KEY
brew install restic
scripts/restore-test.sh
```

表示された件数を、本番の件数（下のコマンド）と比べる。バックアップの時刻より後の記録の分だけ、本番のほうが多くてよい。

```sh
kubectl -n baby-portal exec postgres-0 -- psql -U app_owner -d babyportal -c "
  select 'piyolog.events', count(*), max(occurred_at)::text from piyolog.events
  union all select 'app.users', count(*), max(created_at)::text from app.users"
```

結果を [restore.md](restore.md) の「記録」の表に書く。

```sh
unset RESTIC_PASSWORD AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY
```
