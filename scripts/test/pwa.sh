#!/bin/sh
# Браузерная проверка PWA: сайт с макетом базы + Chromium (cdn.jsdelivr.net подменяется внутри Playwright).
# Перед этим сайт должен быть собран: node scripts/build.mjs
cd "$(dirname "$0")/../.." || exit 1
PORT=${1:-4182}
node --no-warnings scripts/test/dev-server.mjs "$PORT" > /tmp/pwa-server.log 2>&1 &
SERVER=$!
sleep 1.5
python3 scripts/test/e2e-pwa.py "http://localhost:$PORT"
CODE=$?
kill "$SERVER" 2>/dev/null
exit $CODE
