#!/usr/bin/env bash
# Ambil branch `data` secara ringan: hanya index, 4 bulan rollup, 2 bulan katalog,
# dan 8 hari terakhir snapshot per jam. Branch dibuat bila belum ada.
set -euo pipefail

REPO_URL="https://x-access-token:${GH_TOKEN}@github.com/${GITHUB_REPOSITORY}.git"

if git ls-remote --exit-code --heads "$REPO_URL" data >/dev/null 2>&1; then
  git clone -q --depth 1 --filter=blob:none --sparse --branch data "$REPO_URL" data
  cd data
  dirs=()
  for i in 0 1 2 3 4 5 6 7; do
    dirs+=("hourly/$(date -u -d "-$i day" +%Y/%m/%d)")
  done
  for i in 0 1 2 3; do
    dirs+=("rollup/$(date -u -d "$(date -u +%Y-%m-15) -$i month" +%Y-%m)")
  done
  for i in 0 1; do
    dirs+=("catalog/$(date -u -d "$(date -u +%Y-%m-15) -$i month" +%Y-%m)")
  done
  dirs+=("state")
  git sparse-checkout set "${dirs[@]}"
else
  echo "Branch data belum ada; membuat baru."
  mkdir -p data
  cd data
  git init -q -b data
  git remote add origin "$REPO_URL"
fi

git config user.name "github-actions[bot]"
git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
