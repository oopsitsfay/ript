#!/usr/bin/env bash
# Runs the whole backend in one container (Render): 3 share nodes on localhost, the sequencer
# on $PORT (public), and the demo market maker. If any process exits, the container exits so
# the host restarts it; state survives in $DATA_DIR (a persistent disk).
#
# A hackathon shortcut: production runs each node on a different operator.
set -euo pipefail
cd "$(dirname "$0")/.."
PUBLIC_PORT="${PORT:-8080}"
export DATA_DIR="${DATA_DIR:-/data}"

start() { # name, dir, entry, env...
  local name=$1 dir=$2 entry=$3; shift 3
  ( cd "$dir" && exec env "$@" node --import tsx "$entry" 2>&1 | sed -u "s/^/[$name] /" ) &
}

up() { node -e "fetch(process.argv[1]).then(r=>process.exit(r.ok?0:1),()=>process.exit(1))" "$1"; }

for i in 0 1 2; do
  id=$(echo abc | cut -c$((i + 1)))
  start "node-$id" services/node src/main.ts NODE_ID="$id" PORT=$((7001 + i)) HOST=127.0.0.1
done

for _ in $(seq 1 60); do
  up http://127.0.0.1:7001/health && up http://127.0.0.1:7002/health && up http://127.0.0.1:7003/health && break
  sleep 1
done

start sequencer services/sequencer src/main.ts PORT="$PUBLIC_PORT" HOST=0.0.0.0 \
  NODE_URLS=http://127.0.0.1:7001,http://127.0.0.1:7002,http://127.0.0.1:7003

if [ "${RUN_MM:-1}" = "1" ]; then
  for _ in $(seq 1 60); do up "http://127.0.0.1:$PUBLIC_PORT/health" && break; sleep 1; done
  start mm scripts src/mm-bot.ts SEQUENCER_URL="http://127.0.0.1:$PUBLIC_PORT"
fi

wait -n
echo "a backend process exited; stopping so the host restarts the container" >&2
exit 1
