#!/usr/bin/env bash
# Replaces the database and the stored objects with a backup. Everything newer is lost:
#   deployment/scripts/restore.sh /var/backups/sod/2026-12-01T030000Z --yes
set -euo pipefail
from=$(cd "${1:?usage: restore.sh <backup> --yes}" && pwd)
[ "${2:-}" = --yes ] || { echo "This deletes the current data. Add --yes to go on." >&2; exit 1; }
compose=(docker compose --project-directory "$(cd "$(dirname "$0")/.." && pwd)")

(cd "$from" && sha256sum --check --quiet SHA256SUMS)
"${compose[@]}" stop server
"${compose[@]}" up --detach --wait postgres redis
"${compose[@]}" exec -T postgres dropdb -U sod --if-exists --force sod
"${compose[@]}" exec -T postgres createdb -U sod sod
"${compose[@]}" exec -T postgres pg_restore -U sod -d sod --exit-on-error < "$from/database.dump"
docker run --rm -i -v sod_objects:/data alpine:3.23 sh -c 'find /data -mindepth 1 -delete && tar -C /data -xz' < "$from/objects.tar.gz"
# Rooms from before the restore would name players and matches that no longer exist.
"${compose[@]}" exec -T redis redis-cli flushall > /dev/null
"${compose[@]}" up --detach --wait server
