#!/bin/sh
# Браузерная проверка уведомлений. Перед этим: node scripts/build.mjs
cd "$(dirname "$0")/../.." || exit 1
SINK=http://127.0.0.1:4193/
GLOBUS_PUSH_TEST=$SINK node --no-warnings scripts/test/dev-server.mjs 4183 > /tmp/push-server.log 2>&1 &
SERVER=$!
sleep 1.5
python3 scripts/test/e2e-push.py http://localhost:4183 "$SINK"
CODE=$?
kill "$SERVER" 2>/dev/null
exit $CODE
