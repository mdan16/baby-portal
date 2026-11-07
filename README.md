# baby-portal

ぴよログのデータと健康記録を自宅K8sに蓄積し、夫婦でダッシュボードとAIチャットから参照する自作ポータル。

- [要件](docs/requirements.md)
- [設計](docs/design.md)
- [決定記録](docs/decisions.md)
- 運用手順：[初回デプロイ](docs/runbooks/first-deploy.md) / [リストア](docs/runbooks/restore.md) / [フィードURLの差し替え](docs/runbooks/feed-rotation.md) / [アップグレード](docs/runbooks/upgrade.md)

## ローカルで動かす

```sh
docker compose up    # podman compose up でもよい
```

ログに出る招待の URL を Chrome で開き、パスキーを登録する。以降は http://localhost:5173 。
ぴよログを取り込むときは `.env` に `PIYOLOG_FEED_URL_<SLUG>=...`（任意で `DEV_CHILD_NAME_<SLUG>=表示名`）を書く。詳しくは [設計 2.1.1](docs/design.md)。
