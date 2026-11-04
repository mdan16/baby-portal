#!/usr/bin/env bash
# イメージをビルドして GHCR に push し、migrate → 残りの順に apply する（docs/design.md 7.7）
#   事前に：echo "$GHCR_PUSH_TOKEN" | podman login ghcr.io -u mdan16 --password-stdin
#   PLATFORM=linux/amd64 scripts/deploy.sh
set -euo pipefail

image=${IMAGE:-ghcr.io/mdan16/baby-portal}
ns=${NAMESPACE:-baby-portal}
platform=${PLATFORM:-linux/amd64}
runtime=${CONTAINER:-$(command -v podman >/dev/null && echo podman || echo docker)}
cd "$(dirname "$0")/.."

tag=$(git rev-parse --short HEAD)
if [ -n "$(git status --porcelain)" ]; then
  echo "警告：未コミットの変更があります（タグ ${tag} には含まれない変更がイメージに入ります）" >&2
fi

"$runtime" build --platform "$platform" -f deploy/Dockerfile -t "${image}:${tag}" .
"$runtime" push "${image}:${tag}"

rendered=$(mktemp)
trap 'rm -f "$rendered"' EXIT
kubectl kustomize deploy/k8s/overlays/home \
  | sed "s#${image}:latest#${image}:${tag}#" >"$rendered"
if ! grep -q "${image}:${tag}" "$rendered"; then
  echo "マニフェストのイメージを ${tag} に差し替えられませんでした" >&2
  exit 1
fi

kubectl -n "$ns" delete job migrate --ignore-not-found
kubectl apply -f "$rendered" -l 'app.kubernetes.io/name!=poller'
kubectl -n "$ns" rollout status statefulset/postgres --timeout=180s
kubectl -n "$ns" wait --for=condition=complete job/migrate --timeout=180s
kubectl apply -f "$rendered"
echo "deployed ${tag}"
