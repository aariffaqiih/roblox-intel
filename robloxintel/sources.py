"""Endpoint publik Roblox dan Bank Indonesia, beserta fungsi pengambilnya.

Setiap fungsi mengembalikan data yang sudah dinormalisasi DAN daftar `Response`
mentah, supaya setiap angka bisa dilacak ke URL, waktu ambil, dan hash isi.
"""

import re
from urllib.parse import urlencode

from .config import GAMES_BATCH
from .net import HttpError

EXPLORE = "https://apis.roblox.com/explore-api/v1/get-sort-content"
SESSION_ID = "00000000-0000-0000-0000-000000000000"
GAMES = "https://games.roblox.com/v1/games"
PASSES = "https://apis.roblox.com/game-passes/v1/universes/{uid}/game-passes"
PRODUCTS = "https://apis.roblox.com/developer-products/v2/universes/{uid}/developerproducts"
JISDOR = "https://www.bi.go.id/id/statistik/informasi-kurs/jisdor/Default.aspx"


def chart_url(sort_id, country, device, page_token=None):
    params = {"sessionId": SESSION_ID, "sortId": sort_id, "device": device, "country": country}
    if page_token:
        params["pageToken"] = page_token
    return f"{EXPLORE}?{urlencode(params)}"


def games_url(ids):
    return f"{GAMES}?universeIds={','.join(str(i) for i in ids)}"


def passes_url(uid, page_token=None):
    params = {"passView": "Full", "pageSize": 100}
    if page_token:
        params["pageToken"] = page_token
    return f"{PASSES.format(uid=uid)}?{urlencode(params)}"


def products_url(uid, cursor=None):
    params = {"limit": 50}
    if cursor:
        params["cursor"] = cursor
    return f"{PRODUCTS.format(uid=uid)}?{urlencode(params)}"


def game_page_url(place_id):
    return f"https://www.roblox.com/games/{place_id}"


def fetch_chart(client, sort_id, country, device, pages=1):
    """Ambil satu chart. Urutan dalam `items` adalah peringkat resmi (indeks 0 = peringkat 1)."""
    items, responses = [], []
    info, applied, display = None, None, None
    token = None
    partial = None
    for page in range(pages):
        try:
            resp = client.get(chart_url(sort_id, country, device, token))
        except HttpError as exc:
            if page == 0:
                raise
            # Halaman pertama tetap dipakai; kekurangan dicatat sebagai galat kualitas data.
            partial = f"halaman {page + 1} gagal: {exc}"
            break
        responses.append(resp)
        body = resp.json()
        layout = body.get("topicLayoutData") or {}
        info = info or layout.get("infoText")
        applied = applied or body.get("appliedFilters") or body.get("subtitle")
        display = display or body.get("sortDisplayName")
        for g in body.get("games") or []:
            uid = g.get("universeId")
            if uid is None:
                continue
            items.append(
                {
                    "uid": int(uid),
                    "place": g.get("rootPlaceId"),
                    "name": g.get("name") or "",
                    "ccu": g.get("playerCount"),
                    "up": g.get("totalUpVotes"),
                    "down": g.get("totalDownVotes"),
                    "l1": g.get("genreL1") or "",
                    "sponsored": bool(g.get("isSponsored")),
                    "maturity": g.get("contentMaturity"),
                }
            )
        token = body.get("nextPageToken")
        if not token:
            break
    return {
        "sort": sort_id,
        "country": country,
        "device": device,
        "display": display,
        "info": info,
        "applied": applied,
        "items": items,
        "partial": partial,
        "has_more": bool(token),
    }, responses


def fetch_games(client, ids):
    """Detail game per batch 50 ID. Mengembalikan dict uid -> detail ternormalisasi."""
    ids = list(dict.fromkeys(int(i) for i in ids))
    out, responses = {}, []
    for start in range(0, len(ids), GAMES_BATCH):
        batch = ids[start : start + GAMES_BATCH]
        resp = client.get(games_url(batch))
        responses.append(resp)
        for g in resp.json().get("data") or []:
            creator = g.get("creator") or {}
            out[int(g["id"])] = {
                "name": g.get("name") or "",
                "place": g.get("rootPlaceId"),
                "creator_id": creator.get("id"),
                "creator": creator.get("name") or "",
                "creator_type": creator.get("type"),
                "verified": bool(creator.get("hasVerifiedBadge")),
                "l1": g.get("genre_l1") or "",
                "l2": g.get("genre_l2") or "",
                "max": g.get("maxPlayers"),
                "created": g.get("created"),
                "updated": g.get("updated"),
                "visits": g.get("visits"),
                "fav": g.get("favoritedCount"),
                "playing": g.get("playing"),
                "vip_servers": bool(g.get("createVipServersAllowed")),
            }
    return out, responses


def fetch_catalog(client, uid, pass_pages, product_pages):
    """Daftar game pass dan developer product untuk satu game (harga dasar global)."""
    responses = []
    passes, products = [], []
    token = None
    for _ in range(pass_pages):
        resp = client.get(passes_url(uid, token))
        responses.append(resp)
        body = resp.json()
        for p in body.get("gamePasses") or []:
            passes.append(
                [p.get("id"), p.get("displayName") or p.get("name") or "", p.get("price"), bool(p.get("isForSale"))]
            )
        token = body.get("nextPageToken")
        if not token:
            break
    passes_truncated = bool(token)
    cursor = None
    for _ in range(product_pages):
        resp = client.get(products_url(uid, cursor))
        responses.append(resp)
        body = resp.json()
        for p in body.get("developerProducts") or []:
            products.append(
                [
                    p.get("ProductId"),
                    p.get("displayName") or p.get("Name") or "",
                    p.get("PriceInRobux"),
                    bool(p.get("IsForSale")),
                ]
            )
        cursor = body.get("nextPageCursor")
        if not cursor:
            break
    products_truncated = bool(cursor)
    return {
        "passes": passes,
        "products": products,
        "passes_truncated": passes_truncated,
        "products_truncated": products_truncated,
    }, responses


_TAGS = re.compile(r"<[^>]+>")
_SPACE = re.compile(r"\s+")
_JISDOR_ROW = re.compile(r"(\d{1,2} [A-Za-z]+ \d{4})\s+Rp\s*([\d.]+),(\d{2})")
_BULAN = {
    "Januari": 1, "Februari": 2, "Maret": 3, "April": 4, "Mei": 5, "Juni": 6,
    "Juli": 7, "Agustus": 8, "September": 9, "Oktober": 10, "November": 11, "Desember": 12,
}


def parse_jisdor(html):
    """Ambil baris kurs JISDOR terbaru dari halaman Bank Indonesia."""
    text = _SPACE.sub(" ", _TAGS.sub(" ", html)).replace("&nbsp;", " ")
    m = _JISDOR_ROW.search(text)
    if not m:
        return None
    day_txt, whole, cents = m.groups()
    d, month_name, y = day_txt.split(" ")
    month = _BULAN.get(month_name)
    if not month:
        return None
    value = float(whole.replace(".", "") + "." + cents)
    return {"date": f"{int(y):04d}-{month:02d}-{int(d):02d}", "idr_per_usd": value, "label_text": day_txt}


def fetch_jisdor(client):
    try:
        resp = client.get(JISDOR, headers={"Accept": "text/html"})
    except HttpError:
        return None, []
    parsed = parse_jisdor(resp.text())
    if parsed:
        parsed.update({"url": JISDOR, "fetched_at": resp.fetched_at, "sha256": resp.sha256})
    return parsed, [resp]
