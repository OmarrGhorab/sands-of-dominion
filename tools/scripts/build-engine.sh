#!/usr/bin/env bash
# Compiles the Blood simulation to build/sod.wasm.
set -euo pipefail
cd "$(dirname "$0")/../.."
mkdir -p build
(cd engine && "${BLOOD:-blood}" build sod.wasm.root -o ../build/sod.wasm --emit cdylib --target wasm32-unknown-unknown)
