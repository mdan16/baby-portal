# バックアップ用：postgres:18 のクライアント＋ Debian の restic（docs/design.md 8.1）
FROM docker.io/library/postgres:18
LABEL org.opencontainers.image.source=https://github.com/mdan16/baby-portal
RUN apt-get update \
  && apt-get install -y --no-install-recommends restic ca-certificates \
  && rm -rf /var/lib/apt/lists/*
COPY docker/backup/backup.sh /usr/local/bin/backup.sh
USER postgres
ENTRYPOINT ["/usr/local/bin/backup.sh"]
