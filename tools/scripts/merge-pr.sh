#!/usr/bin/env bash
# Squash-merges a pull request once every check on its head commit has passed. Usage: merge-pr.sh <number>
set -euo pipefail
repo="repos/${GITHUB_REPOSITORY:-OmarrGhorab/sands-of-dominion}"
sha="$(gh api "$repo/pulls/$1" --jq .head.sha)"
pending="$(gh api "$repo/commits/$sha/check-runs?per_page=100" --jq 'if .total_count == 0 then "no checks yet" else [.check_runs[] | select(.conclusion != "success" and .conclusion != "skipped") | "\(.name): \(.conclusion // .status)"] | join(", ") end')"
[ -z "$pending" ] || { echo "not merging #$1: $pending"; exit 1; }
gh api -X PUT "$repo/pulls/$1/merge" -f merge_method=squash -f sha="$sha" --jq '"merged #'"$1"': \(.sha)"'
