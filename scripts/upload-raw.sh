#!/usr/bin/env bash
# Unggah arsip respons mentah (bukti) ke GitHub Release bulanan.
# Satu file per jam -> maksimal 744 file per release (batas GitHub: 1000 aset per release).
set -euo pipefail

shopt -s nullglob
files=(out/raw/*.json.gz)
if [ ${#files[@]} -eq 0 ]; then
  echo "Tidak ada arsip baru."
  exit 0
fi
TAG="$(cat out/release_tag.txt)"
if ! gh release view "$TAG" >/dev/null 2>&1; then
  gh release create "$TAG" --title "Arsip mentah $TAG" --latest=false \
    --notes "Respons API Roblox persis seperti diambil kolektor, satu file per jam UTC, lengkap dengan URL, waktu ambil, dan SHA-256. Dipakai sebagai bukti untuk angka di dashboard."
fi
gh release upload "$TAG" "${files[@]}" --clobber
