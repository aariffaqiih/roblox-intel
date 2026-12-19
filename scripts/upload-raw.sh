#!/usr/bin/env bash
# Unggah arsip respons mentah (bukti) ke GitHub Release bulanan.
# Satu file per jam -> maksimal 744 file per release (batas GitHub: 1000 aset per release).
set -euo pipefail

shopt -s nullglob
uploaded=0
for tag_dir in out/raw/raw-*; do
  [ -d "$tag_dir" ] || continue
  files=("$tag_dir"/*.json.gz)
  if [ ${#files[@]} -eq 0 ]; then
    continue
  fi
  TAG="$(basename "$tag_dir")"
  if ! gh release view "$TAG" >/dev/null 2>&1; then
    gh release create "$TAG" --title "Arsip mentah $TAG" --latest=false \
      --notes "Respons API Roblox persis seperti diambil kolektor, satu file per jam UTC, lengkap dengan URL, waktu ambil, dan SHA-256. Dipakai sebagai bukti untuk angka di dashboard."
  fi
  gh release upload "$TAG" "${files[@]}" --clobber
  uploaded=$((uploaded + ${#files[@]}))
done
if [ "$uploaded" -eq 0 ]; then
  echo "Tidak ada arsip baru."
fi
