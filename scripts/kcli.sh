#!/usr/bin/env bash
# 管理用 CLI を使い捨ての Pod（app_owner で接続）で実行する（docs/design.md 4.2.2）
#   scripts/kcli.sh feed status
set -euo pipefail

ns=${NAMESPACE:-baby-portal}
image=${IMAGE:-$(kubectl -n "$ns" get cronjob poller -o jsonpath='{.spec.jobTemplate.spec.template.spec.containers[0].image}')}

overrides=$(node -e '
const [image, ...args] = process.argv.slice(1);
console.log(JSON.stringify({
  spec: {
    securityContext: { runAsNonRoot: true, runAsUser: 1000 },
    imagePullSecrets: [{ name: "ghcr-pull" }],
    containers: [{
      name: "cli", image, stdin: true, stdinOnce: true, tty: process.env.TTY === "1",
      command: ["node", "dist/cli.js", ...args],
      env: [
        { name: "OWNER_PASSWORD", valueFrom: { secretKeyRef: { name: "postgres-owner", key: "password" } } },
        { name: "DATABASE_URL", value: "postgres://app_owner:$(OWNER_PASSWORD)@postgres:5432/babyportal" },
        // invite が招待の URL を表示するため（ConfigMap が無ければパスだけを表示する）
        { name: "PORTAL_ORIGIN", valueFrom: { configMapKeyRef: { name: "baby-portal", key: "PORTAL_ORIGIN", optional: true } } },
      ],
      securityContext: { allowPrivilegeEscalation: false, readOnlyRootFilesystem: true, capabilities: { drop: ["ALL"] } },
    }],
  },
}));' "$image" "$@")

tty_flag=()
if [ -t 0 ]; then tty_flag=(-t); export TTY=1; fi
kubectl -n "$ns" run "cli-$(date +%s)" --rm -i "${tty_flag[@]}" --restart=Never \
  --image="$image" --labels=app.kubernetes.io/name=cli,app.kubernetes.io/part-of=baby-portal \
  --overrides="$overrides"
