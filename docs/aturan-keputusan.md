# Aturan keputusan (dikunci 19 Desember 2026)

Dokumen ini ditulis **sebelum** data pertama dianalisis. Tujuannya mencegah aturan diubah setelah melihat hasil. Setiap perubahan wajib dicatat di bagian Log perubahan, lengkap dengan tanggal dan alasan.

Semua angka di dokumen ini adalah pilihan analis (label **BUKAN FAKTA**). Kode yang menjalankannya ada di `robloxintel/scoring.py` dan `robloxintel/analysis.py`.

## 1. Unit analisis

- Kategori = genre resmi Roblox (`genre_l1`), dengan rincian sub-genre (`genre_l2`). Sumber taksonomi: [Creator Hub — Genres](https://create.roblox.com/docs/production/publishing/experience-genres).
- Pasar utama untuk keputusan: **Indonesia, HP standar** (`country=id`, `device=high_end_phone`). Pasar lain (Filipina, Malaysia, Thailand, Vietnam, global; HP entry-level) dipakai sebagai pembanding.
- Sinyal belanja = urutan chart **Top Earning** resmi (urutan menurut total Robux yang dibelanjakan dalam 7 hari terakhir). Roblox tidak menerbitkan nominalnya.

## 2. Syarat sampel

Kategori hanya diperingkat bila punya minimal **3 game** (genre) atau **2 game** (sub-genre) di Top Earning 1–100 pasar yang dinilai.

## 3. Skor

| Komponen | Sumber | Arah |
|---|---|---|
| uang | Porsi berbobot posisi Top Earning 1–100 (bobot 1 ÷ log2(r+1)) | makin besar makin baik |
| efisiensi | Median (peringkat pemain − peringkat Top Earning) di pasar global (`all\|perangkat`) agar belanja dan CCU global sepadan; selisih pasar lokal tetap dicatat sebagai indeks konsentrasi lokal | makin besar makin baik |
| terbuka | (game ≤180 hari + 1) ÷ (game di Top Earning 1–100 + 2) | makin besar makin baik |
| tidak_dominan | 1 − HHI_norm, dengan HHI_norm = (HHI − 1/N) ÷ (1 − 1/N) atas bobot posisi kategori (untuk N ≥ 2; 1 untuk N = 1) | makin besar makin baik |
| retensi | Porsi kategori di Top Revisited | makin besar makin baik |
| momentum | Sebelum 14 hari data: porsi Top Trending + Up-and-Coming. Setelahnya: porsi berbobot 7 hari terakhir − 7 hari sebelumnya | makin besar makin baik |
| lokal | log(1 + min(3, porsi pasar ÷ porsi global)) ÷ log(4) | makin besar makin baik |

Setiap komponen dinormalisasi min–maks di antara kategori yang memenuhi syarat sampel (pada level sub-genre, bucket `(tanpa sub-genre)` dikeluarkan sebelum normalisasi). Item berstatus `sponsored` dikeluarkan sebelum perhitungan peringkat dan bobot kategori.

**Set bobot** (jumlah 100):

| Set | uang | efisiensi | terbuka | tidak_dominan | retensi | momentum | lokal |
|---|---|---|---|---|---|---|---|
| Seimbang (bawaan) | 25 | 10 | 20 | 15 | 10 | 10 | 10 |
| Fokus uang | 40 | 20 | 10 | 10 | 10 | 5 | 5 |
| Fokus pemula | 15 | 5 | 30 | 25 | 10 | 10 | 5 |

- Skor Peluang = Σ(bobot × komponen) ÷ Σ bobot × 100.
- Kecocokan Tim = rubrik `facts/team_fit.json` (5 kriteria, nilai 1–5, bobot 25/20/20/15/20), diubah ke 0–100.
- Skor Gabungan = √(Skor Peluang × Kecocokan Tim).

## 4. Dasar evaluasi

- Kurang dari 3 hari data harian: snapshot per jam terbaru.
- 3 hari atau lebih: rata-rata 7 hari data harian terakhir (tanggal WIB), diboboti jumlah jam snapshot terkumpul tiap hari (`hours`).
- Syarat **hari penuh** untuk kalender mingguan (`full_weeks`): terkumpul `≥75%` dari jam yang diharapkan dan minimal `18` jam pada tanggal WIB tersebut.

## 5. Gerbang keyakinan

| Gerbang | Ambang | Wajib? |
|---|---|---|
| Kelengkapan | ≥95% snapshot per jam dalam 14 hari terakhir (termasuk hari berjalan) | wajib |
| Siklus mingguan | ≥2 minggu penuh Senin–Minggu WIB (masing-masing 7 hari memenuhi syarat hari penuh) | wajib |
| Selisih nyata | Rentang 95% selisih Skor Gabungan #1 − #2 tidak menyentuh 0 pada **Level-1 dan Level-2** (stratified moving-block bootstrap blok 3 hari menjaga kronologi tiap paruh minggu saat ≥14 hari, atau circular block 3 hari saat 7–13 hari; 500 resample) | wajib |
| Sensitivitas bobot | Pilihan #1 tetap #1 di ≥2 dari 3 set bobot pada **Level-1 dan Level-2** | wajib |
| Stabilitas | Kendall tau antar dua minggu penuh terakhir ≥0,70 **dan** pilihan #1 di 3 besar pada ≥3 dari 4 minggu terakhir | tidak wajib |
| Efek musim | Tidak ada hari evaluasi di dalam kalender musim | tidak wajib |

- **Rendah**: ada gerbang wajib yang gagal.
- **Sedang**: semua gerbang wajib lolos, tetapi stabilitas atau efek musim gagal.
- **Tinggi**: semua lolos.

Kalender musim (perkiraan, BUKAN FAKTA): 15 Des–10 Jan (Natal, Tahun Baru, libur semester), 20 Jun–15 Jul (libur kenaikan kelas), serta jendela Ramadan & Idulfitri Indonesia (perkiraan lunar: 2026: 18 Feb–31 Mar; 2027: 7 Feb–20 Mar; 2028: 28 Jan–9 Mar). Sesuaikan bila kalender pendidikan atau hari raya resmi berbeda, lalu catat di log.

## 6. Yang tidak boleh dilakukan

- Mengubah bobot, ambang, atau rubrik karena tidak suka hasilnya.
- Menyebut kategori "menang" bila gerbang selisih nyata gagal. Tulis "seri".
- Menyajikan estimasi pihak ketiga sebagai fakta.

## Log perubahan

| Tanggal | Perubahan | Alasan |
|---|---|---|
| 2026-12-19 | Versi pertama dikunci | – |
| 2026-12-19 | Menyamakan penggunaan `momentum_from_rollups` di `stability` & `bootstrap_gap`, menambah penghitungan ulang rollup hari belum lengkap (7 hari terakhir), mengisolasi katalog per tanggal tanpa membawa sisa hari kemarin, menandai item bersponsor & katalog terpotong >500, serta menambah chart konteks (`fun-with-friends`, `most-popular`, `top-paid-access`) di luar skoring utama. | Perbaikan bug konsistensi statistik, keaktualan, dan transparansi batas data tanpa mengubah bobot, ambang gerbang, maupun skor `team_fit.json`. |
| 2026-12-19 | Audit data awal (hari ke-1): mengisolasi `efisiensi` (`eff_gap`) ke pasar global (`all\|perangkat`), mengganti `top3_conc` pada `tidak_dominan` dengan `1 - HHI_norm`, mengecualikan `(tanpa sub-genre)` dari normalisasi Level-2, mengganti bootstrap i.i.d. menjadi *stratified moving-block bootstrap* (blok 3 hari menjaga kronologi momentum), menambah gerbang `separation` & `weights` untuk Level-2, menyaring item `sponsored` dari metrik/overindex, mewajibkan syarat hari penuh (`≥75%` dan `≥18` jam) + rata-rata tertimbang jam, menyaring item katalog dummy/iklan (`≥50.000` R$) dengan agregasi median per game + flag `is_gift`, serta menambah jendela Ramadan/Idulfitri Indonesia. | Menghilangkan konfounding metrik, bias sampel kecil, autokorelasi bootstrap, kebocoran harga sentinel 999B R$, dan kontradiksi rekomendasi sebelum data 14 hari terakumulasi. Bobot komponen dan rubrik `team_fit.json` tetap tidak diubah. |
