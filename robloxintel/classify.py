"""Klasifikasi produk (game pass & developer product) berdasarkan kata kunci nama.

Ini aturan analis (BUKAN FAKTA). Aturan dibaca berurutan, aturan pertama yang cocok
menang. Nama dan harga produknya sendiri adalah FAKTA dari API Roblox.
"""

import re
from statistics import median

RULES = [
    ("hadiah", "Hadiah untuk teman", r"\bgift|\bhadiah"),
    ("revive", "Hidup lagi / revive", r"reviv|respawn|extra li[fv]e|second chance|hidup lagi"),
    ("lewati", "Lewati progres", r"\bskip|\bunlock all|instant|rebirth|\bauto\b|auto[- ]?(farm|collect|clicker|hatch|roll|sell|fish)"),
    ("gacha", "Gacha / telur / peti / spin", r"\begg|\bcrate|\bchest|\bspin|re-?roll|\broll|gacha|\bluck|lucky|\bcase\b|mystery|\bbox\b|\bpack\b"),
    ("boost", "Boost / pengganda", r"\b\d+(\.\d+)?x\b|\bx\d+\b|double|triple|boost|faster|\bspeed|multiplier|\bfast\b"),
    ("mata_uang", "Mata uang dalam game", r"coins?|cash|money|gems?|diamonds?|gold|tokens?|bucks|credits?|\bpoints?|crystals?|shards?|\buang|koin"),
    ("vip", "VIP / premium", r"\bvip\b|premium|\bmvp\b|\belite\b|sultan|supporter|donat"),
    ("server", "Server privat / admin", r"\badmin|commands?\b|private server|\bserver"),
    ("kosmetik", "Kosmetik", r"skin|trail|aura|emote|cosmetic|\btitle|\btag\b|colou?r|effect|outfit|\bhat\b|glow|rainbow|neon|nametag|chat"),
    ("bundel", "Bundel / paket awal", r"starter|bundle|\bkit\b|\bpaket|\bdeal|offer"),
    ("item", "Item / alat / hewan / kendaraan", r"sword|gun|rifle|revolver|pistol|weapon|tool|fruit|\bpet\b|pets\b|car\b|vehicle|bike|boat|plane|rod\b|hammer|gear|slot|storage|inventory|backpack|capacity|base|plot"),
]
OTHER = ("lainnya", "Lainnya")
_COMPILED = [(cid, label, re.compile(pattern, re.IGNORECASE)) for cid, label, pattern in RULES]
CLASS_LABELS = {cid: label for cid, label, _ in RULES}
CLASS_LABELS[OTHER[0]] = OTHER[1]

# Titik harga yang umum dipakai kreator. Dipakai hanya untuk membulatkan rekomendasi (BUKAN FAKTA).
PRICE_POINTS = [5, 10, 15, 19, 25, 29, 35, 39, 45, 49, 59, 69, 75, 79, 89, 99, 119, 129, 149, 175, 199, 249,
                299, 349, 399, 449, 499, 599, 699, 799, 899, 999, 1199, 1499, 1999, 2499]


def classify(name):
    text = name or ""
    for cid, _label, rx in _COMPILED:
        if rx.search(text):
            return cid
    return OTHER[0]


def nearest_price_point(value):
    if value is None:
        return None
    return min(PRICE_POINTS, key=lambda p: (abs(p - value), p))


def summarize_catalog(entry):
    """Ringkasan satu game: jumlah produk, produk yang dijual, dan kelas."""
    passes = entry.get("passes") or []
    products = entry.get("products") or []

    def rows(items, kind):
        out = []
        for pid, name, price, for_sale in items:
            out.append({
                "id": pid, "name": name, "price": price, "for_sale": bool(for_sale) and price is not None,
                "kind": kind, "cls": classify(name),
            })
        return out

    all_rows = rows(passes, "pass") + rows(products, "product")
    selling = [r for r in all_rows if r["for_sale"]]
    return {
        "n_pass": len(passes),
        "n_product": len(products),
        "n_pass_sale": sum(1 for r in selling if r["kind"] == "pass"),
        "n_product_sale": sum(1 for r in selling if r["kind"] == "product"),
        "rows": all_rows,
    }


def blueprint(summaries):
    """Agregasi beberapa game pembanding menjadi bahan blueprint toko (HITUNGAN)."""
    summaries = [s for s in summaries if s]
    n = len(summaries)
    if n == 0:
        return None
    classes = {}
    for s in summaries:
        seen = set()
        for r in s["rows"]:
            if not r["for_sale"]:
                continue
            c = classes.setdefault(r["cls"], {"games": 0, "pass_prices": [], "product_prices": [], "examples": []})
            if r["cls"] not in seen:
                c["games"] += 1
                seen.add(r["cls"])
            (c["pass_prices"] if r["kind"] == "pass" else c["product_prices"]).append(r["price"])
            if len(c["examples"]) < 6:
                c["examples"].append({"name": r["name"], "price": r["price"], "kind": r["kind"]})

    def stats(values):
        if not values:
            return None
        values = sorted(values)
        q = lambda p: values[min(len(values) - 1, int(round(p * (len(values) - 1))))]
        return {"n": len(values), "median": median(values), "p25": q(0.25), "p75": q(0.75),
                "min": values[0], "max": values[-1]}

    out = []
    for cid, c in classes.items():
        out.append({
            "cls": cid,
            "label": CLASS_LABELS.get(cid, cid),
            "games": c["games"],
            "share": round(c["games"] / n, 4),
            "pass": stats(c["pass_prices"]),
            "product": stats(c["product_prices"]),
            "examples": c["examples"],
        })
    out.sort(key=lambda x: (-x["share"], x["cls"]))
    return {
        "n_games": n,
        "median_pass_count": median([s["n_pass_sale"] for s in summaries]),
        "median_product_count": median([s["n_product_sale"] for s in summaries]),
        "classes": out,
    }
