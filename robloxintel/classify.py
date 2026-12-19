"""Klasifikasi produk (game pass & developer product) berdasarkan kata kunci nama.

Ini aturan analis (BUKAN FAKTA). Aturan dibaca berurutan, aturan pertama yang cocok
menang. Aturan hadiah (is_gift) dipisahkan sebagai atribut agar tidak menelan
kelas item inti (mata uang, gacha, vip, bundel). Nama dan harga produk adalah FAKTA.
"""

import re
from statistics import median

from .config import MAX_VALID_CATALOG_PRICE

_GIFT_RX = re.compile(r"\bgift(?:ing|s)?\b|\bhadiah", re.IGNORECASE)
_STRIP_GIFT = re.compile(r"\[?\s*\bgift(?:ing|s)?\b(?:\s+(?:for|to))?\s*[:!\-❤️🎁]*\s*\]?|\bhadiah\b", re.IGNORECASE)
_DUMMY_PROD = re.compile(
    r"\[ad\]|\bad\s*video\s*reward\b|\bdisabled\b|\bunused\b|\bdiscontinued\b|\btest\b|^[-_.\s]+$",
    re.IGNORECASE,
)

RULES = [
    ("revive", "Hidup lagi / revive", r"reviv|respawn|extra li[fv]e|second chance|hidup lagi"),
    ("lewati", "Lewati progres", r"\bskip|\bunlock all|instant|rebirth|\bauto\b|auto[- ]?(farm|collect|clicker|hatch|roll|sell|fish)"),
    ("bundel", "Bundel / paket awal", r"starter|bundle|\bkit\b|\bpaket|\bdeal|\boffer"),
    ("gacha", "Gacha / telur / peti / spin", r"\begg|\bcrate|\bchest|\bspin|re-?roll|\broll|gacha|\bluck|lucky|\bcase\b|mystery|\bbox\b|\bpack\b"),
    ("boost", "Boost / pengganda", r"\b\d+(\.\d+)?x\b|\bx\d+\b|double|triple|boost|faster|\bspeed|multiplier|\bfast\b"),
    ("mata_uang", "Mata uang dalam game", r"doubloons?|tix|yen|rub(?:y|ies)|emeralds?|coins?|cash|money|gems?|diamonds?|gold|tokens?|bucks|credits?|\bpoints?|crystals?|shards?|\buang|koin|\bxp\b"),
    ("donasi", "Donasi / tip", r"\bdonat(?:e|ion|ing)?\b|sumbangan|tip\s*jar"),
    ("vip", "VIP / premium", r"\bvip\b|premium|\bmvp\b|\belite\b|sultan|supporter"),
    ("server", "Server privat / admin", r"\badmin|commands?\b|private server|\bserver"),
    ("kosmetik", "Kosmetik", r"skin|trail|aura|emote|cosmetic|\btitle|\btag\b|colou?r|effect|outfit|\bhat\b|glow|rainbow|neon|nametag|chat"),
    ("item", "Item / alat / hewan / kendaraan", r"sword|gun|rifle|revolver|pistol|weapon|tool|fruit|\bpet\b|pets\b|car\b|vehicle|bike|boat|plane|rod\b|hammer|gear|slot|storage|inventory|backpack|capacity|base|plot"),
]
OTHER = ("lainnya", "Lainnya")
_COMPILED = [(cid, label, re.compile(pattern, re.IGNORECASE)) for cid, label, pattern in RULES]
CLASS_LABELS = {cid: label for cid, label, _ in RULES}
CLASS_LABELS[OTHER[0]] = OTHER[1]

# Titik harga yang umum dipakai kreator. Dipakai hanya untuk membulatkan rekomendasi (BUKAN FAKTA).
PRICE_POINTS = [5, 10, 15, 19, 25, 29, 35, 39, 45, 49, 59, 69, 75, 79, 89, 99, 119, 129, 149, 175, 199, 249,
                299, 349, 399, 449, 499, 599, 699, 799, 899, 999, 1199, 1499, 1999, 2499]


def is_gift(name):
    return bool(_GIFT_RX.search(name or ""))


def validate_item(name, price, for_sale):
    """Pisahkan produk dijual yang valid dari placeholder/iklan/tes atau harga ekstrem."""
    if not for_sale:
        return False, "not_for_sale"
    if price is None or price < 1:
        return False, "unpriced"
    if price >= MAX_VALID_CATALOG_PRICE or _DUMMY_PROD.search(name or ""):
        return False, "dummy_or_outlier"
    return True, None


def classify(name):
    raw = name or ""
    text = _STRIP_GIFT.sub(" ", raw).strip()
    for cid, _label, rx in _COMPILED:
        if rx.search(text):
            return cid
    return OTHER[0]


def nearest_price_point(value):
    if value is None:
        return None
    return min(PRICE_POINTS, key=lambda p: (abs(p - value), p))


def summarize_catalog(entry):
    """Ringkasan satu game: jumlah produk valid, tersaring, fitur gift, dan kelas."""
    passes = entry.get("passes") or []
    products = entry.get("products") or []

    def rows(items, kind):
        out = []
        for pid, name, price, for_sale in items:
            valid, reason = validate_item(name, price, bool(for_sale))
            out.append({
                "id": pid, "name": name, "price": price, "for_sale": valid,
                "raw_for_sale": bool(for_sale), "filtered_reason": reason,
                "kind": kind, "cls": classify(name), "gift": is_gift(name),
            })
        return out

    all_rows = rows(passes, "pass") + rows(products, "product")
    selling = [r for r in all_rows if r["for_sale"]]
    return {
        "n_pass": len(passes),
        "n_product": len(products),
        "n_pass_sale": sum(1 for r in selling if r["kind"] == "pass"),
        "n_product_sale": sum(1 for r in selling if r["kind"] == "product"),
        "n_filtered_dummy": sum(1 for r in all_rows if r["filtered_reason"] == "dummy_or_outlier"),
        "n_filtered_unpriced": sum(1 for r in all_rows if r["filtered_reason"] == "unpriced"),
        "n_gift": sum(1 for r in selling if r["gift"]),
        "passes_truncated": bool(entry.get("passes_truncated")),
        "products_truncated": bool(entry.get("products_truncated")),
        "rows": all_rows,
    }


def blueprint(summaries):
    """Agregasi dua tahap (median per game -> median antar-game) menjadi blueprint toko (HITUNGAN)."""
    summaries = [s for s in summaries if s]
    n = len(summaries)
    if n == 0:
        return None
    classes = {}
    filtered_dummy = sum(s.get("n_filtered_dummy", 0) for s in summaries)
    truncated_games = sum(1 for s in summaries if s.get("passes_truncated") or s.get("products_truncated"))

    for s in summaries:
        per_game = {}
        for r in s["rows"]:
            if not r["for_sale"]:
                continue
            pg = per_game.setdefault(r["cls"], {"pass": [], "product": [], "gift": False, "ex": None})
            pg[r["kind"]].append(r["price"])
            if r["gift"]:
                pg["gift"] = True
            if pg["ex"] is None:
                pg["ex"] = {"name": r["name"], "price": r["price"], "kind": r["kind"]}
        for cid, pg in per_game.items():
            c = classes.setdefault(cid, {
                "games": 0, "gift_games": 0,
                "pass_meds": [], "product_meds": [],
                "n_pass_items": 0, "n_product_items": 0, "examples": [],
            })
            c["games"] += 1
            if pg["gift"]:
                c["gift_games"] += 1
            if pg["pass"]:
                c["pass_meds"].append(median(pg["pass"]))
                c["n_pass_items"] += len(pg["pass"])
            if pg["product"]:
                c["product_meds"].append(median(pg["product"]))
                c["n_product_items"] += len(pg["product"])
            if pg["ex"] and len(c["examples"]) < 6:
                c["examples"].append(pg["ex"])

    def stats(values, n_items):
        if not values:
            return None
        values = sorted(values)
        q = lambda p: values[min(len(values) - 1, int(round(p * (len(values) - 1))))]
        return {
            "n": len(values), "n_items": n_items, "median": round(median(values), 1),
            "p25": round(q(0.25), 1), "p75": round(q(0.75), 1),
            "min": values[0], "max": values[-1],
        }

    out = []
    for cid, c in classes.items():
        out.append({
            "cls": cid,
            "label": CLASS_LABELS.get(cid, cid),
            "games": c["games"],
            "share": round(c["games"] / n, 4),
            "gift_games": c["gift_games"],
            "gift_share": round(c["gift_games"] / n, 4),
            "pass": stats(c["pass_meds"], c["n_pass_items"]),
            "product": stats(c["product_meds"], c["n_product_items"]),
            "examples": c["examples"],
        })
    out.sort(key=lambda x: (-x["share"], x["cls"]))
    return {
        "n_games": n,
        "median_pass_count": median([s["n_pass_sale"] for s in summaries]),
        "median_product_count": median([s["n_product_sale"] for s in summaries]),
        "filtered_dummy": filtered_dummy,
        "truncated_games": truncated_games,
        "classes": out,
    }
