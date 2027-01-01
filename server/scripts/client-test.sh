#!/usr/bin/env bash
# Runs the browser's network client against a real server with the stand-in world:
#   scripts/with-services.sh scripts/client-test.sh
set -euo pipefail
cd "$(dirname "$0")/.."

cargo build --example stand_in
PORT=${PORT:-18080}
LISTEN=127.0.0.1:$PORT METRICS_LISTEN=127.0.0.1:$((PORT + 1)) SPECTATOR_DELAY_SECONDS=1 \
  "${CARGO_TARGET_DIR:-target}/debug/examples/stand_in" &
server=$!
trap 'kill -INT $server; wait $server || true' EXIT
curl --silent --fail --retry 30 --retry-connrefused --retry-delay 1 --output /dev/null "http://127.0.0.1:$PORT/health/ready"

cd ../client
SOD_SERVER=http://127.0.0.1:$PORT npx vitest run src/network/online/live.test.ts
