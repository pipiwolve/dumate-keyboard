#!/usr/bin/env bash
# Record the README's screenshots and GIFs from the page.
#
#   ./run.sh              start Chrome + the page server, then stop
#   ./run.sh tour         record one scene        (tour | knob-skills | knob-scroll | blink | eco)
#   ./run.sh all          record every scene
#   ./run.sh encode       re-derive the crops from the recordings and write shots/*.gif
#
# Needs: node (with ws installed in this directory), ffmpeg, python3 with numpy
# and Pillow, and Google Chrome. Working files land in tools/shots/work/.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PORT="${DK_PORT:-8123}"
CHROME="${CHROME:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}"
PROFILE="$HERE/work/profile"

mkdir -p "$HERE/work"

if [ ! -d "$HERE/node_modules/ws" ]; then
  echo "installing ws..."
  (cd "$HERE" && npm install --silent --no-fund --no-audit)
fi

start_chrome() {
  if curl -sf --max-time 2 "http://localhost:9222/json/version" >/dev/null; then
    echo "chrome already up on 9222"
    return
  fi
  rm -f "$PROFILE/SingletonLock"
  # SwiftShader keeps WebGL working without a GPU; the viewport matches the
  # 1440x1200 the crops in re-encode.js are measured against.
  "$CHROME" --headless=new --remote-debugging-port=9222 \
    --user-data-dir="$PROFILE" --window-size=1440,1200 --hide-scrollbars \
    --enable-unsafe-swiftshader --no-first-run --no-default-browser-check \
    --disable-features=Translate --no-sandbox about:blank \
    >"$HERE/work/chrome.log" 2>&1 &
  for _ in $(seq 1 20); do
    sleep 0.5
    curl -sf --max-time 2 "http://localhost:9222/json/version" >/dev/null && break
  done
  echo "chrome up on 9222"
}

start_server() {
  if curl -sf --max-time 2 "http://localhost:$PORT/index.html" >/dev/null; then
    echo "page already served on $PORT"
    return
  fi
  # The page must come over HTTP: file:// taints the canvas and three.js throws
  # a SecurityError when it uploads the round screen's texture.
  (cd "$HERE/../.." && python3 -m http.server "$PORT" >"$HERE/work/http.log" 2>&1 &)
  for _ in $(seq 1 20); do
    sleep 0.5
    curl -sf --max-time 2 "http://localhost:$PORT/index.html" >/dev/null && break
  done
  echo "page served on $PORT"
}

run_scene() {
  echo "--- $1 ---"
  node "$HERE/scene-$1.js"
}

start_chrome
start_server

target="${1:-}"
case "$target" in
  ""|up)   echo "ready. scenes: tour knob-skills knob-scroll blink eco" ;;
  all)     for s in tour knob-skills knob-scroll blink eco; do run_scene "$s"; done
           node "$HERE/re-encode.js" ;;
  encode)  node "$HERE/re-encode.js" ;;
  *)       run_scene "$target" ;;
esac
