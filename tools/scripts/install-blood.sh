#!/usr/bin/env bash
# Installs the pinned Blood toolchain on Linux x86-64. Blood has no backward compatibility before 1.0,
# so raise the version only together with a passing determinism suite.
set -euo pipefail
version=0.0.30
sha256=634709a5df3dcea0b6922ad6d48c426cfe92987f1457c4a13e678ab4915cf1ab
dir="$HOME/.blood/toolchains/v$version"
if [ ! -x "$dir/blood" ]; then
  tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
  curl -fsSL --retry 3 -o "$tmp/blood.tar.gz" "https://github.com/anomalyco/blood/releases/download/v$version/blood-$version-linux-x86_64.tar.gz"
  echo "$sha256  $tmp/blood.tar.gz" | sha256sum -c -
  mkdir -p "$dir"
  tar -xzf "$tmp/blood.tar.gz" -C "$dir"
fi
mkdir -p "$HOME/.blood/bin"
ln -sfn "$dir/blood" "$HOME/.blood/bin/blood"
"$HOME/.blood/bin/blood" --version
