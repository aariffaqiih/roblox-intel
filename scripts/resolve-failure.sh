#!/usr/bin/env bash
# Tutup Issue kegagalan yang terbuka setelah run kembali sukses.
set -uo pipefail

LABEL="${1:-collector-failure}"
RUN_URL="${GITHUB_SERVER_URL}/${GITHUB_REPOSITORY}/actions/runs/${GITHUB_RUN_ID}"
OPEN_NUMS="$(gh issue list --label "$LABEL" --state open --json number --jq '.[].number' 2>/dev/null || true)"
for num in $OPEN_NUMS; do
  gh issue close "$num" --comment "Kolektor pulih pada run sukses: ${RUN_URL}" || true
done
