#!/usr/bin/env bash
# Buat atau beri komentar pada Issue saat kolektor gagal.
set -uo pipefail

LABEL="${1:-collector-failure}"
gh label create "$LABEL" --color B60205 --description "Kolektor data gagal" --force >/dev/null 2>&1 || true
OPEN_NUM="$(gh issue list --label "$LABEL" --state open --json number --jq '.[0].number // empty' 2>/dev/null || true)"
RUN_URL="${GITHUB_SERVER_URL}/${GITHUB_REPOSITORY}/actions/runs/${GITHUB_RUN_ID}"
if [ -z "${OPEN_NUM}" ]; then
  gh issue create --label "$LABEL" \
    --title "Kolektor data gagal [${LABEL}] ($(date -u +%Y-%m-%dT%H:%MZ))" \
    --body "Run gagal: ${RUN_URL}

Issue ini otomatis ditutup setelah run kembali berhasil."
else
  gh issue comment "$OPEN_NUM" --body "Kegagalan berulang ($(date -u +%Y-%m-%dT%H:%MZ)): ${RUN_URL}" || true
fi
