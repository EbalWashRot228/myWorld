#!/bin/sh
# Браузерная проверка входа, сохранения и друзей: поднимает сайт с макетом базы на свободном порту и прогоняет обе проверки.
# Перед этим сайт должен быть собран: node scripts/build.mjs
cd "$(dirname "$0")/../.." || exit 1
PORT=${1:-4181}
node --no-warnings scripts/test/dev-server.mjs "$PORT" > /tmp/e2e-server.log 2>&1 &
SERVER=$!
sleep 1.5
python3 scripts/test/e2e-accounts.py "http://localhost:$PORT"
CODE=$?
python3 scripts/test/e2e-friends.py "http://localhost:$PORT" || CODE=1
kill "$SERVER" 2>/dev/null
exit $CODE
