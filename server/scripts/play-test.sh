#!/usr/bin/env bash
# Lets browsers, and ten players without one, play against each other on the real server with the real rules. Needs build/sod.wasm and a
# built client:
#   scripts/with-services.sh scripts/play-test.sh
set -euo pipefail
cd "$(dirname "$0")/.."

cargo build --bin sod-server
PORT=${PORT:-18090}
files=$(mktemp -d)
DATABASE_URL=${DATABASE_URL:-$TEST_DATABASE_URL} REDIS_URL=${REDIS_URL:-$TEST_REDIS_URL} STORAGE_URL="file://$files" \
  SIMULATION_WASM="$PWD/../build/sod.wasm" CLIENT_ORIGINS=http://localhost:4174 SECURE_COOKIES=false LIMIT_SCALE=1000 \
  LISTEN=127.0.0.1:$PORT METRICS_LISTEN=127.0.0.1:$((PORT + 1)) SPECTATOR_DELAY_SECONDS=1 \
  "${CARGO_TARGET_DIR:-target}/debug/sod-server" &
server=$!
trap 'kill -INT $server; wait $server || true; rm -rf "$files"' EXIT
curl --silent --fail --retry 30 --retry-connrefused --retry-delay 1 --output /dev/null "http://127.0.0.1:$PORT/health/ready"

cd ../client
export SOD_SERVER=http://127.0.0.1:$PORT
npx vitest run src/network/online/crowd.test.ts
CLIENT_PORT=4174 npx playwright test online.spec.ts "$@"
