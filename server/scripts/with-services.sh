#!/usr/bin/env bash
# Runs a command with a private PostgreSQL and Redis, and stops them afterwards:
#   scripts/with-services.sh cargo test
# Needs the PostgreSQL server programs (PG_BIN) and redis-server. CI uses service containers instead.
set -euo pipefail

pg_bin=${PG_BIN:-$(printf '%s\n' /usr/lib/postgresql/*/bin | sort -V | tail -1)}
work=$(mktemp -d)
chmod 755 "$work"
free_port() { python3 -c 'import socket; s = socket.socket(); s.bind(("127.0.0.1", 0)); print(s.getsockname()[1])'; }
pg_port=$(free_port)
redis_port=$(free_port)

# PostgreSQL refuses to run as root.
as_owner() { "$@"; }
mkdir "$work/pg"
if [ "$(id -u)" = 0 ]; then
  chown postgres "$work/pg"
  as_owner() { runuser -u postgres -- "$@"; }
fi

stop() {
  as_owner "$pg_bin/pg_ctl" -D "$work/pg/data" -m immediate stop >/dev/null 2>&1 || true
  if [ -f "$work/redis.pid" ]; then kill "$(cat "$work/redis.pid")" 2>/dev/null || true; fi
  rm -rf "$work"
}
trap stop EXIT

as_owner "$pg_bin/initdb" -D "$work/pg/data" -U postgres --encoding=UTF8 --locale=C.UTF-8 --auth=trust --no-sync >/dev/null
as_owner "$pg_bin/pg_ctl" -D "$work/pg/data" -l "$work/pg/log" -w \
  -o "-p $pg_port -k $work/pg -c listen_addresses=127.0.0.1 -c fsync=off -c max_connections=300" start >/dev/null
redis-server --port "$redis_port" --bind 127.0.0.1 --save '' --daemonize yes \
  --pidfile "$work/redis.pid" --dir "$work" >/dev/null

export TEST_DATABASE_URL="postgres://postgres@127.0.0.1:$pg_port/postgres"
export TEST_REDIS_URL="redis://127.0.0.1:$redis_port"
"$@"
