#!/usr/bin/env bash
# Renders studio/particles/plumes.blood with Bloodshot and packs client/public/sprites/*.webp.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"; root="$here/../.."
source "$here/env.sh"
size="${SIZE:-128}"
cp "$root/studio/particles/plumes.blood" "$BLOODSHOT_HOME/src/examples/flagship/sod_plumes.blood"
cd "$BLOODSHOT_HOME"
./scripts/bloodshot build sod_plumes
at=$(seq -s, -f 'f%g' 0 31)
out="$(mktemp -d)"; trap 'rm -rf "$out"' EXIT
pids=()
for entry in 0:smoke 1:dust 2:fire; do
  ./target/sod_plumes --set "kind=${entry%%:*}" --size "${size}x${size}" --scale 1 --fps 16 \
    --shutter-samples 1 --no-audio --negative --stills "$out/${entry##*:}" --at "$at" >"$out/${entry##*:}.log" 2>&1 & pids+=($!)
done
for pid in "${pids[@]}"; do wait "$pid" || { tail -5 "$out"/*.log >&2; exit 1; }; done
python3 "$here/pack_plumes.py" "$out" "$root/client/public/sprites"
