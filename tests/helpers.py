"""Data uji: klien HTTP palsu dan pembuat snapshot sintetis berbentuk sama dengan data asli."""

import hashlib
import json
from datetime import timedelta
from pathlib import Path

from robloxintel.config import GLOBAL_SORT_KEY, all_keys
from robloxintel.util import iso

FIXTURES = Path(__file__).parent / "fixtures"


def fixture_text(name):
    return (FIXTURES / name).read_text(encoding="utf-8")


class FakeResponse:
    def __init__(self, url, body, status=200, headers=None):
        self.url = url
        self.body = body.encode("utf-8") if isinstance(body, str) else body
        self.status = status
        self.fetched_at = "2026-12-19T09:07:00Z"
        self.sha256 = hashlib.sha256(self.body).hexdigest()
        self.headers = headers or {}

    def text(self):
        return self.body.decode("utf-8")

    def json(self):
        return json.loads(self.text())


class FakeClient:
    """Mengembalikan isi pertama yang potongan URL-nya cocok."""

    def __init__(self, routes):
        self.routes = routes
        self.seen = []

    def get(self, url, headers=None):
        self.seen.append(url)
        for part, body in self.routes:
            if part in url:
                return FakeResponse(url, body)
        raise AssertionError(f"URL tidak terduga: {url}")

    def stats(self):
        return {"calls": len(self.seen), "failures": 0, "retries": 0, "throttled_429": 0}


# uid: (nama, l1, l2, umur_hari, max, ccu)
GAMES = {
    101: ("Sim Egg", "Simulation", "Incremental Simulator", 30, 8, 100),
    102: ("Survive Night", "Survival", "1 vs All", 200, 12, 300),
    103: ("Sim Tycoon", "Simulation", "Tycoon", 400, 6, 50),
    104: ("Anime RPG", "RPG", "Action RPG", 900, 20, 200),
    105: ("Sim Click", "Simulation", "Incremental Simulator", 60, 8, 80),
    106: ("Escape Room", "Survival", "Escape", 20, 4, 40),
    107: ("City RP", "Roleplay & Avatar Sim", "Life", 1500, 30, 500),
    108: ("Sim Fish", "Simulation", "Incremental Simulator", 100, 10, 120),
    109: ("Hunt", "Survival", "1 vs All", 90, 10, 90),
    110: ("Lokal Tycoon", "Simulation", "Tycoon", 45, 6, 5),
}


def make_snapshot(at, te_order=None, all_order=None):
    te_order = te_order or [101, 102, 103, 104, 105, 106, 107, 108, 109, 110]
    all_order = all_order or [107, 104, 102, 101, 108, 103, 105, 109, 106]
    charts = {}

    def items(order):
        return [[u, GAMES[u][5], 900, 100] for u in order]

    for key in all_keys():
        market = key.split("|")[0]
        charts[f"{key}|top-earning"] = {"fetched_at": iso(at), "urls": [f"https://example/{key}/te"], "sha256": ["x"],
                                         "info": "sorted by total robux spent in the last 7 days", "applied": key,
                                         "items": items(all_order if market == "all" else te_order)}
        charts[f"{key}|top-revisited"] = {"fetched_at": iso(at), "urls": ["u"], "sha256": ["x"], "items": items([102, 101, 107])}
        charts[f"{key}|top-trending"] = {"fetched_at": iso(at), "urls": ["u"], "sha256": ["x"], "items": items([106, 110, 101])}
        charts[f"{key}|up-and-coming"] = {"fetched_at": iso(at), "urls": ["u"], "sha256": ["x"], "items": items([110, 109])}
    charts[GLOBAL_SORT_KEY] = {"fetched_at": iso(at), "urls": ["u"], "sha256": ["x"], "items": items([107, 102, 104])}
    games = {}
    for uid, (name, l1, l2, age, mx, ccu) in GAMES.items():
        games[str(uid)] = {
            "name": name, "place": uid * 10, "creator_id": uid % 7, "creator": f"Studio {uid % 7}", "creator_type": "Group",
            "verified": True, "l1": l1, "l2": l2, "max": mx,
            "created": iso(at - timedelta(days=age)), "updated": iso(at - timedelta(days=3)),
            "visits": 1000 * uid, "fav": 10 * uid, "playing": ccu,
        }
    hour = at.strftime("%Y-%m-%dT%H")
    return {"schema": 1, "at": iso(at), "hour": hour, "charts": charts, "games": games,
            "expected_charts": len(charts), "errors": [], "archive": f"https://example/raw-{hour}.json.gz"}


def make_catalog(day_iso):
    games = {
        "101": {"passes": [[1, "VIP", 199, True], [2, "2x Coins", 149, True]],
                "products": [[3, "100 Coins", 49, True], [4, "Lucky Egg", 99, True], [5, "Old", None, False]]},
        "105": {"passes": [[6, "Auto Clicker", 99, True], [7, "2x Speed", 129, True]],
                "products": [[8, "500 Gems", 79, True]]},
        "108": {"passes": [[9, "VIP", 249, True]], "products": [[10, "Spin", 25, True], [11, "1000 Cash", 59, True]]},
    }
    return {"schema": 1, "date": day_iso, "at": day_iso + "T00:05:00Z", "games": games, "sources": {},
            "fx": {"date": day_iso, "idr_per_usd": 18423.0, "url": "https://www.bi.go.id/", "fetched_at": day_iso + "T00:05:00Z"},
            "targets": 3, "errors": [], "content_sha256": "abc"}
