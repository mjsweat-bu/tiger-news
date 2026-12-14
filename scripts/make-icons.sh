#!/usr/bin/env bash
# Renders public/icons/*.png from scripts/icon.html using headless Google Chrome.
set -euo pipefail
cd "$(dirname "$0")/.."
CHROME="${CHROME:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}"
for size in 512 192 180; do
  out="public/icons/icon-$size.png"
  [ "$size" = 180 ] && out="public/icons/apple-touch-icon.png"
  "$CHROME" --headless=new --disable-gpu --hide-scrollbars --force-device-scale-factor=1 \
    --window-size="$size,$size" --screenshot="$PWD/$out" "file://$PWD/scripts/icon.html" >/dev/null 2>&1
  echo "wrote $out"
done
