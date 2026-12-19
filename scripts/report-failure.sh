#!/usr/bin/env bash
# Buat satu Issue saat kolektor gagal. Tidak membuat Issue baru selama masih ada yang terbuka.
set -uo pipefail

LABEL="collector-failure"
gh label create "$LABEL" --color B60205 --description "Kolektor data gagal" --force >/dev/null 2>&1 || true
OPEN="$(gh issue list --label "$LABEL" --state open --json number --jq 'length' 2>/dev/null || echo 0)"
if [ "${OPEN:-0}" = "0" ]; then
  gh issue create --label "$LABEL" \
    --title "Kolektor data gagal ($(date -u +%Y-%m-%dT%H:%MZ))" \
    --body "Run gagal: ${GITHUB_SERVER_URL}/${GITHUB_REPOSITORY}/actions/runs/${GITHUB_RUN_ID}

Issue ini tidak dibuat ulang selama masih terbuka. Tutup setelah diperbaiki."
fi
