#!/usr/bin/env bash
# イメージをビルドして K8s の registry に push し、migrate → 残りの順に apply する（docs/design.md 7.7）
#   REGISTRY=<レジストリ> scripts/deploy.sh
set -euo pipefail

: "${REGISTRY:?REGISTRY（ノード上のローカルレジストリ）を指定してください}"
ns=${NAMESPACE:-baby-portal}
platform=${PLATFORM:-linux/amd64}
runtime=${CONTAINER:-$(command -v podman >/dev/null && echo podman || echo docker)}
cd "$(dirname "$0")/.."

tag=$(git rev-parse --short HEAD)
if [ -n "$(git status --porcelain)" ]; then
  echo "警告：未コミットの変更があります（タグ ${tag} には含まれない変更がイメージに入ります）" >&2
fi

"$runtime" build --platform "$platform" -f deploy/Dockerfile -t "${REGISTRY}/baby-portal:${tag}" .
if [ "$runtime" = podman ]; then
  podman push --tls-verify=false "${REGISTRY}/baby-portal:${tag}"
else
  docker push "${REGISTRY}/baby-portal:${tag}"
fi

rendered=$(mktemp)
trap 'rm -f "$rendered"' EXIT
kubectl kustomize deploy/k8s/overlays/home \
  | sed "s#registry.local/baby-portal:latest#registry.local/baby-portal:${tag}#" >"$rendered"

kubectl -n "$ns" delete job migrate --ignore-not-found
kubectl apply -f "$rendered" -l 'app.kubernetes.io/name!=poller'
kubectl -n "$ns" rollout status statefulset/postgres --timeout=180s
kubectl -n "$ns" wait --for=condition=complete job/migrate --timeout=180s
kubectl apply -f "$rendered"
echo "deployed ${tag}"
