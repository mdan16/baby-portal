#!/usr/bin/env bash
# static/icons/icon.svg から PWA のアイコン（PNG）を作る（docs/design.md 5.2.3）。macOS の Chrome を使う
set -euo pipefail
cd "$(dirname "$0")/.."
chrome=${CHROME:-"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"}
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

render() { # <size> <padding%> <out>
  local size=$1 pad=$2 out=$3
  cat >"$tmp/page.html" <<HTML
<!doctype html><html><body style="margin:0;background:#c0573e">
<img src="file://$PWD/static/icons/icon.svg" style="display:block;width:${size}px;height:${size}px;box-sizing:border-box;padding:$((size * pad / 100))px">
</body></html>
HTML
  "$chrome" --headless --disable-gpu --hide-scrollbars --force-device-scale-factor=1 \
    --window-size="$size,$size" --screenshot="$tmp/out.png" "file://$tmp/page.html" >/dev/null 2>&1
  mv "$tmp/out.png" "$out"
}

render 192 0 static/icons/icon-192.png
render 512 0 static/icons/icon-512.png
render 180 0 static/icons/apple-touch-icon.png
render 512 10 static/icons/icon-maskable-512.png # 端末が丸く切り抜いても絵が欠けないよう余白を取る
sips -g pixelWidth -g pixelHeight static/icons/*.png | grep -v '^\s*$'
