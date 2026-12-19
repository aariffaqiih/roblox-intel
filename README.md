# Roblox Market Intel

Dashboard riset pasar Roblox untuk tim 4 vibe coder yang membuat game pertama. Fokus: Indonesia di HP, dibandingkan dengan Filipina, Malaysia, Thailand, Vietnam, dan global.

Dashboard menjawab satu pertanyaan: **kategori game apa yang sebaiknya kita buat, dan apa langkah minggu ini?**

## Cara membaca dashboard dalam 5 menit

1. **Keputusan**: kategori pilihan, tiga alasan, tiga langkah minggu ini, dan tingkat keyakinan. Kalau keyakinan masih *Rendah*, jalankan langkah riset (main pembanding, prototipe) tetapi tunda keputusan besar.
2. **Rencana Aksi**: lingkup MVP, toko awal dengan harga acuan, checklist rilis, target 30/60/90 hari, dan kapan berhenti. Bisa dicetak.
3. **Minggu Ini**: maksimal 5 perubahan yang perlu ditindaklanjuti.
4. Halaman lain (Peta Peluang, Kategori, Pembanding) untuk menggali "kenapa".

Setiap angka punya label. Klik labelnya untuk melihat bukti:

- **FAKTA**: dari sumber resmi, dengan link langsung dan arsip respons mentah.
- **HITUNGAN**: dihitung dari FAKTA, rumusnya ditampilkan.
- **BUKAN FAKTA**: estimasi pihak ketiga, asumsi, bobot, atau saran.

## Cara kerja

```
API publik Roblox ──(Actions / Cloudflare Cron)──> kolektor Python
   ├─ tiap 5 menit : `collect-live` (--tier live) -> state/live.json -> Pages (~25 detik)
   ├─ tiap jam UTC : `collect` -> 4 chart x 6 pasar x 2 HP + Top Playing Now + 5 chart konteks + detail game
   │                  -> branch `data` (snapshot ringkas) + Release bulanan (respons mentah + SHA-256)
   └─ tiap hari WIB : katalog harga 50 game teratas tiap pasar (terisolasi per hari + arsip SHA-256) + kurs JISDOR
mesin metrik + skor -> JSON -> GitHub Pages (dashboard, polling 60 detik)
```

Hanya pustaka standar Python. Tidak ada build step untuk dashboard.

| Folder | Isi |
|---|---|
| `robloxintel/` | kolektor, metrik, skor, analisis, pembangun situs |
| `site/` | dashboard (HTML, CSS, JS) + audit harga lokal HP Indonesia & log prototipe |
| `facts/` | fakta resmi dengan teks kutipan, estimasi pihak ketiga, rubrik tim, peta konsep |
| `docs/` | aturan keputusan yang dikunci, temuan endpoint |
| `cloudflare-cron/` | Cloudflare Worker Cron Trigger opsional untuk memicu `collect-live` & `collect` tepat waktu |
| `tests/` | unit test (`python -m unittest discover -t . -s tests`) |
| `.github/workflows/` | `collect-live` (5 menit), `collect` (per jam/harian), `verify-facts` (mingguan), `ci` |

## Setup pertama (sekali saja)

Jalankan dari folder `roblox-intel`, satu perintah per baris (berlaku di Command Prompt maupun PowerShell):

```powershell
# 1. Pasang GitHub CLI, lalu BUKA TERMINAL BARU agar perintah gh dikenali
winget install --id GitHub.cli -e

# 2. Login (pilih GitHub.com, HTTPS, login lewat browser)
gh auth login

# 3. Cek test lokal (opsional tapi disarankan)
python -m unittest discover -t . -s tests -v

# 4. Buat repo publik dan push
git init -b main
git add .
git commit -m "Roblox Market Intel: kolektor, metrik, dashboard"
gh repo create aariffaqiih/roblox-intel --public --source . --push

# 5. Aktifkan GitHub Pages dengan sumber GitHub Actions
gh api -X POST repos/aariffaqiih/roblox-intel/pages -f build_type=workflow

# 6. Jalankan kolektor pertama kali (semua tier)
gh workflow run collect.yml -f force=all
gh workflow run verify.yml
```

Dashboard tayang di `https://aariffaqiih.github.io/roblox-intel/` setelah run pertama selesai (sekitar 5–10 menit).

### Opsional: Pemicu Cloudflare Worker Cron (disarankan agar 100% aktual)

Jadwal `cron` GitHub Actions sering tertunda 5–20 menit dan otomatis dimatikan setelah 60 hari tanpa commit di `main`. Untuk pemicu presisi gratis:

```powershell
cd cloudflare-cron
npm install
npx wrangler login
npx wrangler secret put GH_DISPATCH_TOKEN   # isi GitHub PAT izin Actions: Write untuk repo ini
npm run deploy
```

Bila `git commit` meminta identitas, isi dulu `git config --global user.name "Nama"` dan `git config --global user.email "email@contoh.com"`.

## Perintah lokal

```powershell
python -m robloxintel fetch-chart --country id --device high_end_phone --limit 20
python -m robloxintel run --force all          # kumpulkan ke ./data dan bangun ./_site
python -m robloxintel build-site               # bangun ulang situs dari ./data
python -m robloxintel verify-facts             # cek link dan kutipan fakta
python -m robloxintel probe                    # uji perilaku endpoint
python -m http.server 8000 -d _site            # buka http://localhost:8000
```

## Batasan yang perlu diingat

- Roblox tidak menerbitkan pendapatan atau jumlah penjualan per game. Sinyal belanja berasal dari urutan Top Earning.
- Jumlah pemain per game selalu global. Filter negara hanya mengubah urutan chart.
- Endpoint chart tidak didokumentasikan resmi dan bisa berubah. Galat akan muncul di panel kualitas data dan membuka Issue otomatis.
- Harga dari API adalah harga dasar global. Harga regional aktif bawaan untuk game pass (maksimal diskon 70% dari harga dasar) dan opsional untuk developer product; catat harga aktual HP Indonesia di panel Audit Harga Lokal pada tab Pembanding.
- Katalog developer product dibatasi maksimal 10 halaman (500 item); game yang melampaui batas ditandai `Terpotong` di UI.
- `explore-api` menerapkan filter perangkat/lokasi sebelum paginasi sehingga satu halaman bisa berisi kurang dari 100 game, dan sebagian game teratas tidak mengisi `genre_l2` (peringatan bias tampil di sub-genre).
- Jadwal GitHub Actions minimal 5 menit dan bisa tertunda; gunakan `cloudflare-cron/` bila butuh pemicu konsisten.
- GitHub mematikan workflow terjadwal di repo publik bila tidak ada aktivitas repo selama 60 hari. Bila dashboard berhenti diperbarui, aktifkan lagi di tab Actions (atau andalkan `cloudflare-cron/`).
- Branch `data` tumbuh sekitar 0,5 GB per tahun. Panel kualitas data membaca ukuran repositori aktual via GitHub API dan memberi peringatan di 700 MB; saat itu arsipkan branch lama (misalnya ganti nama menjadi `data-2027`) dan mulai branch baru.
