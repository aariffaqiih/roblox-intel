#!/usr/bin/env bash
# Commit data baru ke branch `data`, dengan retry bila push bentrok.
set -euo pipefail

cd data
git add -A .
if git diff --cached --quiet; then
  echo "Tidak ada perubahan data."
  exit 0
fi
git commit -q -m "data: $(date -u +%Y-%m-%dT%H:%MZ)"
for i in 1 2 3; do
  if git push -q origin HEAD:data; then
    echo "Data tersimpan."
    exit 0
  fi
  sleep $((i * 5))
  git pull -q --rebase origin data || true
done
echo "Push data gagal setelah 3 percobaan." >&2
exit 1
