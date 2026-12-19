"""Parameter per kategori, dihitung dari satu snapshot chart resmi Roblox.

Semua angka di sini berlabel HITUNGAN: dihitung dari data FAKTA (urutan chart,
jumlah pemain, detail game) dengan rumus di FORMULAS.
"""

import math
from statistics import median

from .config import SORT_LABELS
from .util import parse_iso, rnd

NO_GENRE = "(tanpa genre)"
NO_SUBGENRE = "(tanpa sub-genre)"
SEP = " › "

FORMULAS = {
    "te_n50": "Jumlah game kategori ini di peringkat 1–50 Top Earning.",
    "te_n100": "Jumlah game kategori ini di peringkat 1–100 Top Earning.",
    "te_share50": "te_n50 ÷ jumlah game di peringkat 1–50.",
    "te_wshare": "Porsi berbobot posisi di Top Earning 1–100. Bobot posisi r = 1 ÷ log2(r + 1), lalu dibagi total bobot. Peringkat 1 berbobot 1,00; peringkat 10 berbobot 0,29; peringkat 100 berbobot 0,15.",
    "best_rank": "Peringkat Top Earning terbaik milik kategori ini.",
    "top3_conc": "Bobot tiga game teratas kategori ÷ total bobot kategori di Top Earning 1–100. Mendekati 1 berarti didominasi segelintir game.",
    "creators": "Jumlah kreator berbeda (grup atau user) di Top Earning 1–100.",
    "new90_n": "Jumlah game berumur ≤90 hari (dari tanggal dibuat) di Top Earning 1–100.",
    "new180_n": "Jumlah game berumur ≤180 hari di Top Earning 1–100.",
    "new_share_s": "(new180_n + 1) ÷ (te_n100 + 2). Porsi game baru dengan penghalusan Laplace agar kategori bersampel kecil tidak tampil 0% atau 100%.",
    "eff_gap": "Median dari (peringkat jumlah pemain − peringkat Top Earning) untuk game kategori ini. Peringkat pemain dihitung di antara game Top Earning 1–100. Positif berarti belanja lebih tinggi daripada jumlah pemainnya. Catatan: jumlah pemain dari Roblox selalu global.",
    "ccu_sum": "Jumlah pemain serentak (global) game kategori ini di Top Earning 1–100 saat diambil.",
    "maxp_med": "Median kapasitas server (maxPlayers) game kategori ini di Top Earning 1–100.",
    "upd_days_med": "Median hari sejak update terakhir game kategori ini di Top Earning 1–100.",
    "like_med": "Median rasio suka: suka ÷ (suka + tidak suka).",
    "rev_n": "Jumlah game kategori ini di Top Revisited (diurutkan menurut proporsi pengguna yang kembali setelah seminggu).",
    "rev_share": "rev_n ÷ jumlah game di Top Revisited.",
    "trend_n": "Jumlah game kategori ini di gabungan Top Trending dan Up-and-Coming (tanpa duplikat).",
    "trend_share": "trend_n ÷ jumlah game unik di Top Trending dan Up-and-Coming.",
}

# Field yang bernilai 0 bila kategori tidak muncul dalam satu jam (porsi/hitungan).
ZERO_FILL = [
    "te_n50", "te_n100", "te_share50", "te_wshare", "creators", "new90_n", "new180_n",
    "ccu_sum", "rev_n", "rev_share", "trend_n", "trend_share",
]
# Field yang dirata-rata hanya pada jam ketika kategori muncul.
WHEN_PRESENT = ["best_rank", "top3_conc", "new_share_s", "eff_gap", "maxp_med", "upd_days_med", "like_med"]


def position_weight(rank):
    return 1.0 / math.log2(rank + 1)


def genre_label(game, level):
    l1 = (game or {}).get("l1") or NO_GENRE
    if level == 1:
        return l1
    l2 = (game or {}).get("l2") or NO_SUBGENRE
    return f"{l1}{SEP}{l2}"


def _med(values):
    values = [v for v in values if v is not None]
    return median(values) if values else None


def chart_items(snap, key, sort_id):
    chart = (snap.get("charts") or {}).get(f"{key}|{sort_id}")
    return (chart or {}).get("items") or []


def compute(snap, key, level=1):
    """Hitung parameter kategori untuk satu pasar|perangkat dari satu snapshot."""
    games = snap.get("games") or {}
    now = parse_iso(snap.get("at"))
    te = chart_items(snap, key, "top-earning")[:100]
    revisit = chart_items(snap, key, "top-revisited")
    trend_ids = []
    for sort_id in ("top-trending", "up-and-coming"):
        for item in chart_items(snap, key, sort_id):
            if item[0] not in trend_ids:
                trend_ids.append(item[0])

    order = sorted(range(len(te)), key=lambda i: -(te[i][1] or 0))
    ccu_rank = {i: r + 1 for r, i in enumerate(order)}
    total_w = sum(position_weight(r) for r in range(1, len(te) + 1)) or 1.0
    n_top50 = min(50, len(te)) or 1

    acc = {}

    def bucket(genre):
        if genre not in acc:
            acc[genre] = {
                "n50": 0, "n100": 0, "w": 0.0, "best": None, "ws": [], "creators": set(),
                "new90": 0, "new180": 0, "gaps": [], "maxp": [], "upd": [], "likes": [],
                "ccu": 0, "rev": 0, "trend": 0,
            }
        return acc[genre]

    for i, item in enumerate(te):
        uid, ccu, up, down = item[0], item[1], item[2], item[3]
        game = games.get(str(uid)) or {}
        b = bucket(genre_label(game, level))
        rank = i + 1
        w = position_weight(rank)
        b["n100"] += 1
        if rank <= 50:
            b["n50"] += 1
        b["w"] += w
        b["ws"].append(w)
        b["best"] = rank if b["best"] is None else min(b["best"], rank)
        if game.get("creator_id") is not None:
            b["creators"].add(game.get("creator_id"))
        created = parse_iso(game.get("created"))
        if created and now:
            age = (now - created).total_seconds() / 86400.0
            if age <= 90:
                b["new90"] += 1
            if age <= 180:
                b["new180"] += 1
        updated = parse_iso(game.get("updated"))
        if updated and now:
            b["upd"].append(max(0.0, (now - updated).total_seconds() / 86400.0))
        b["gaps"].append(ccu_rank[i] - rank)
        b["maxp"].append(game.get("max"))
        if up is not None and down is not None and (up + down) > 0:
            b["likes"].append(up / (up + down))
        b["ccu"] += ccu or 0

    for item in revisit:
        bucket(genre_label(games.get(str(item[0])), level))["rev"] += 1
    for uid in trend_ids:
        bucket(genre_label(games.get(str(uid)), level))["trend"] += 1

    out = {}
    for genre, b in acc.items():
        ws = sorted(b["ws"], reverse=True)
        out[genre] = {
            "te_n50": b["n50"],
            "te_n100": b["n100"],
            "te_share50": rnd(b["n50"] / n_top50),
            "te_wshare": rnd(b["w"] / total_w),
            "best_rank": b["best"],
            "top3_conc": rnd(sum(ws[:3]) / b["w"]) if b["w"] else None,
            "creators": len(b["creators"]),
            "new90_n": b["new90"],
            "new180_n": b["new180"],
            "new_share_s": rnd((b["new180"] + 1) / (b["n100"] + 2)),
            "eff_gap": _med(b["gaps"]),
            "ccu_sum": b["ccu"],
            "maxp_med": _med(b["maxp"]),
            "upd_days_med": rnd(_med(b["upd"]), 1),
            "like_med": rnd(_med(b["likes"])),
            "rev_n": b["rev"],
            "rev_share": rnd(b["rev"] / len(revisit)) if revisit else 0.0,
            "trend_n": b["trend"],
            "trend_share": rnd(b["trend"] / len(trend_ids)) if trend_ids else 0.0,
        }
    return {
        "genres": out,
        "n_te": len(te),
        "n_rev": len(revisit),
        "n_trend": len(trend_ids),
    }


def average(metric_list):
    """Rata-rata beberapa hasil `compute` (misalnya 24 jam dalam satu hari)."""
    metric_list = [m for m in metric_list if m]
    if not metric_list:
        return {"genres": {}, "n": 0}
    n = len(metric_list)
    genres = set()
    for m in metric_list:
        genres.update(m["genres"].keys())
    out = {}
    for g in genres:
        rows = [m["genres"].get(g) for m in metric_list]
        present = [r for r in rows if r]
        avg = {}
        for f in ZERO_FILL:
            avg[f] = rnd(sum((r or {}).get(f) or 0 for r in rows) / n)
        for f in WHEN_PRESENT:
            vals = [r.get(f) for r in present if r.get(f) is not None]
            avg[f] = rnd(sum(vals) / len(vals)) if vals else None
        avg["hours_present"] = len(present)
        out[g] = avg
    return {"genres": out, "n": n}


def te_ranks(snap, key, top=100):
    """uid -> peringkat Top Earning (1..top) untuk satu pasar|perangkat."""
    return {item[0]: i + 1 for i, item in enumerate(chart_items(snap, key, "top-earning")[:top])}


def sort_label(sort_id):
    return SORT_LABELS.get(sort_id, sort_id)
