#!/usr/bin/env bash
# Writes the database and the stored objects into a new directory:
#   deployment/scripts/backup.sh /var/backups/sod [days to keep]
# Objects in S3 or R2 are not included: turn on versioning there.
set -euo pipefail
target=${1:?usage: backup.sh <directory> [days to keep]}
keep=${2:-14}
compose=(docker compose --project-directory "$(cd "$(dirname "$0")/.." && pwd)")

umask 077
made="$target/$(date -u +%Y-%m-%dT%H%M%SZ)"
mkdir -p "$made.part"
# The database goes first: every object it mentions already exists when the objects are copied.
"${compose[@]}" exec -T postgres pg_dump -U sod -Fc sod > "$made.part/database.dump"
docker run --rm -v sod_objects:/data:ro alpine:3.23 tar -C /data -cz . > "$made.part/objects.tar.gz"
# Only complete backups carry the final name.
(cd "$made.part" && sha256sum database.dump objects.tar.gz > SHA256SUMS)
mv "$made.part" "$made"
find "$target" -mindepth 1 -maxdepth 1 -type d -name '20*Z' -mtime "+$keep" -exec rm -r {} +
echo "$made"
