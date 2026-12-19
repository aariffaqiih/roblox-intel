# Temuan endpoint (dicek manual 19 Desember 2026)

File ini akan ditimpa oleh `python -m robloxintel probe` bila dijalankan ulang.

| Temuan | Bukti |
|---|---|
| Chart diambil dari `explore-api/v1/get-sort-content` dengan `sortId`, `device`, `country`. Halaman Top Earning berisi 100 game dan memakai `pageToken`. | [Top Earning ID](https://apis.roblox.com/explore-api/v1/get-sort-content?sessionId=00000000-0000-0000-0000-000000000000&sortId=top-earning&device=high_end_phone&country=id) |
| Filter negara bekerja untuk `id`, `ph`, `all` (terlihat di `appliedFilters`). | [Top Earning PH, HP entry-level](https://apis.roblox.com/explore-api/v1/get-sort-content?sessionId=00000000-0000-0000-0000-000000000000&sortId=top-earning&device=low_end_phone&country=ph) |
| Top Playing Now mengabaikan filter: "Results for all devices and locations". | [Top Playing Now](https://apis.roblox.com/explore-api/v1/get-sort-content?sessionId=00000000-0000-0000-0000-000000000000&sortId=top-playing-now&device=high_end_phone&country=id) |
| `sortId=most-engaging` mengembalikan HTTP 404. | – |
| `games.roblox.com/v1/games` menerima 50 ID; 100 ID ditolak HTTP 400. | [contoh](https://games.roblox.com/v1/games?universeIds=7326934954) |
| Game pass: `apis.roblox.com/game-passes/v1/universes/{id}/game-passes?passView=Full&pageSize=100`, halaman berikut lewat `pageToken`. | [Blox Fruits](https://apis.roblox.com/game-passes/v1/universes/994732206/game-passes?passView=Full&pageSize=2) |
| Developer product: `apis.roblox.com/developer-products/v2/universes/{id}/developerproducts?limit=50`, halaman berikut lewat `cursor` (nilai dari `nextPageCursor`). | [99 Nights](https://apis.roblox.com/developer-products/v2/universes/7326934954/developerproducts?limit=50) |
| `games.roblox.com/v1/games/{id}/game-passes` (endpoint lama) mengembalikan HTTP 404. | – |
| Halaman JISDOR Bank Indonesia menampilkan tabel tanggal + kurs dalam HTML biasa. | [JISDOR](https://www.bi.go.id/id/statistik/informasi-kurs/jisdor/Default.aspx) |
| CORS belum diuji dari browser. Dashboard tidak bergantung padanya karena membaca JSON hasil kolektor. | jalankan `probe` |
