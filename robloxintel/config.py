"""Konfigurasi tetap. Semua nilai di sini dipakai oleh kolektor, metrik, dan situs."""

import os
from datetime import timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
FACTS_DIR = ROOT / "facts"
SITE_SRC = ROOT / "site"
DOCS_DIR = ROOT / "docs"

DEFAULT_REPO = os.environ.get("GITHUB_REPOSITORY") or "aariffaqiih/roblox-intel"

# Waktu Indonesia Barat. Indonesia tidak memakai daylight saving, jadi offset tetap.
WIB = timezone(timedelta(hours=7), "WIB")

# Kode negara dan perangkat persis seperti opsi filter di explore-api Roblox.
MARKETS = [
    ("id", "Indonesia"),
    ("ph", "Filipina"),
    ("my", "Malaysia"),
    ("th", "Thailand"),
    ("vn", "Vietnam"),
    ("all", "Global (semua lokasi)"),
]
SEA_MARKETS = ["id", "ph", "my", "th", "vn"]
DEVICES = [
    ("high_end_phone", "HP standar"),
    ("low_end_phone", "HP entry-level"),
]

# (sortId, jumlah halaman). Satu halaman Top Earning berisi 100 game.
SORTS = [
    ("top-earning", 2),
    ("top-trending", 1),
    ("up-and-coming", 1),
    ("top-revisited", 1),
]
# Top Playing Now selalu global ("Results for all devices and locations").
GLOBAL_SORTS = [("top-playing-now", 1)]
GLOBAL_SORT_KEY = "all|any|top-playing-now"

# Chart konteks tambahan (tidak dipakai untuk skoring utama agar bobot terkunci tetap terjaga).
CONTEXT_MARKETS = [
    ("id", "high_end_phone"),
    ("all", "high_end_phone"),
]
CONTEXT_SORTS = [
    ("fun-with-friends", 1),
    ("most-popular", 1),
]
CONTEXT_GLOBAL_SORTS = [("top-paid-access", 1)]

SORT_LABELS = {
    "top-earning": "Top Earning",
    "top-trending": "Top Trending",
    "up-and-coming": "Up-and-Coming",
    "top-revisited": "Top Revisited",
    "top-playing-now": "Top Playing Now",
    "fun-with-friends": "Fun with Friends",
    "most-popular": "Most Popular",
    "top-paid-access": "Top Paid Access",
}

DEFAULT_MARKET = "id"
DEFAULT_DEVICE = "high_end_phone"
DEFAULT_KEY = f"{DEFAULT_MARKET}|{DEFAULT_DEVICE}"

GAMES_BATCH = 50  # 50 ID diterima, 100 ID ditolak HTTP 400 (dicek 19 Des 2026).
LIVE_WINDOW_POINTS = 576  # 48 jam x 12 titik per jam (interval 5 menit).
LIVE_MAX_GAMES = 200
LIVE_SITE_GAMES = 30
CATALOG_TOP_N = 50
CATALOG_PASS_PAGES = 5
CATALOG_PRODUCT_PAGES = 10
CATALOG_MAX_RETRIES = 2
MAX_VALID_CATALOG_PRICE = 50000
ROLLUP_MIN_RATIO = 0.75
ROLLUP_MIN_HOURS = 18
BLOCK_BOOTSTRAP_LEN = 3
# Batas waktu untuk katalog per run (detik sejak advance_catalog mulai) & batas total run.
CATALOG_BUDGET_S = 300
CATALOG_MAX_RUN_S = 600

# Jeda minimal antarpermintaan per awalan URL (detik). explore-api membalas HTTP 429
# bila diminta 5 kali per detik dari GitHub Actions (run 19 Des 2026).
PACE = [
    ("https://apis.roblox.com/explore-api/", 1.0),
]
DEFAULT_PACE_S = 0.2
HISTORY_DAYS_SITE = 90

# Batas peringatan ukuran branch data (byte).
DATA_SIZE_WARN = 700 * 1024 * 1024


def market_name(code):
    return dict(MARKETS).get(code, code)


def device_name(code):
    return dict(DEVICES).get(code, code)


def all_keys():
    return [f"{m}|{d}" for m, _ in MARKETS for d, _ in DEVICES]
