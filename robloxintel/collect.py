"""Kolektor: memutuskan tier yang jatuh tempo, mengambil data, dan menyimpannya.

Tier:
- live   (tiap run, ~5 menit): jumlah pemain game yang dipantau  -> state/live.json
- hourly (sekali per jam UTC): semua chart x pasar x perangkat + detail game
- daily  (sekali per tanggal WIB): katalog harga + kurs JISDOR
"""

import hashlib
import json
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from . import rollup, store
from .config import (
    CATALOG_BUDGET_S, CATALOG_PASS_PAGES, CATALOG_PRODUCT_PAGES, CATALOG_TOP_N, DEFAULT_KEY, DEFAULT_REPO, DEVICES,
    GLOBAL_SORT_KEY, GLOBAL_SORTS, LIVE_MAX_GAMES, LIVE_WINDOW_POINTS, MARKETS, SORTS, all_keys,
)
from .net import Client, HttpError
from .sources import fetch_catalog, fetch_chart, fetch_games, fetch_jisdor
from .util import (
    hour_bucket, iso, parse_date, parse_iso, read_json, utcnow, wib_date, write_json, write_json_gz,
)


def release_tag(hour_dt):
    return f"raw-{hour_dt:%Y-%m}"


def raw_asset_name(hour_str):
    return f"raw-{hour_str}.json.gz"


def archive_url(repo, hour_str):
    hour_dt = parse_iso(hour_str + ":00:00Z")
    return f"https://github.com/{repo}/releases/download/{release_tag(hour_dt)}/{raw_asset_name(hour_str)}"


def _raw_entry(resp):
    return {"url": resp.url, "fetched_at": resp.fetched_at, "status": resp.status, "sha256": resp.sha256,
            "body": resp.text()}


def plan_tiers(index, now, force=None):
    last_hourly = index.get("last_hourly")
    last_catalog = index.get("last_catalog")
    hourly = force in ("hourly", "all") or not last_hourly or last_hourly != hour_bucket(now)
    daily = force in ("daily", "all") or not last_catalog or last_catalog != wib_date(now).isoformat()
    return {"live": True, "hourly": bool(hourly), "daily": bool(daily)}


def collect_hourly(client, now, repo):
    jobs = []
    for m, _ in MARKETS:
        for d, _ in DEVICES:
            for sort_id, pages in SORTS:
                jobs.append((f"{m}|{d}|{sort_id}", sort_id, m, d, pages))
    for sort_id, pages in GLOBAL_SORTS:
        jobs.append((GLOBAL_SORT_KEY, sort_id, "all", "high_end_phone", pages))

    charts, raw, errors = {}, [], []

    def run(job):
        key, sort_id, m, d, pages = job
        try:
            chart, responses = fetch_chart(client, sort_id, m, d, pages)
            return key, chart, responses, None
        except (HttpError, ValueError, json.JSONDecodeError) as exc:
            return key, None, [], f"{key}: {exc}"

    # explore-api dibatasi oleh jeda per host di Client; 2 worker cukup untuk menutup latensi.
    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(run, jobs))

    chart_meta = {}
    for key, chart, responses, err in results:
        if err:
            errors.append(err)
            continue
        if chart.get("partial"):
            errors.append(f"{key}: {chart['partial']}")
        raw.extend(_raw_entry(r) for r in responses)
        seen = set()
        items = []
        dups = 0
        for it in chart["items"]:
            if it["uid"] in seen:
                dups += 1
                continue
            seen.add(it["uid"])
            items.append([it["uid"], it["ccu"], it["up"], it["down"]])
            chart_meta[it["uid"]] = it
        charts[key] = {
            "fetched_at": responses[0].fetched_at if responses else None,
            "urls": [r.url for r in responses],
            "sha256": [r.sha256 for r in responses],
            "info": chart["info"],
            "applied": chart["applied"],
            "display": chart["display"],
            "duplicates": dups,
            "partial": chart.get("partial"),
            "items": items,
        }

    if not charts:
        raise RuntimeError("Semua permintaan chart gagal. Snapshot tidak disimpan. " + "; ".join(errors[:3]))

    ids = sorted(chart_meta)
    try:
        details, responses = fetch_games(client, ids)
        raw.extend(_raw_entry(r) for r in responses)
    except (HttpError, ValueError, json.JSONDecodeError) as exc:
        details = {}
        errors.append(f"games: {exc}")

    games = {}
    for uid in ids:
        g = details.get(uid)
        if g is None:
            c = chart_meta[uid]
            g = {"name": c["name"], "place": c["place"], "l1": c["l1"], "l2": "", "missing_detail": True}
        games[str(uid)] = g

    hour = hour_bucket(now)
    snap = {
        "schema": 1,
        "at": iso(now),
        "hour": hour,
        "charts": charts,
        "games": games,
        "expected_charts": len(jobs),
        "errors": errors,
        "archive": archive_url(repo, hour),
    }
    bundle = {"hour": hour, "collected_at": iso(now), "responses": raw}
    return snap, bundle


def catalog_targets(snap, top_n=CATALOG_TOP_N):
    """Game yang katalognya diambil. Indonesia HP standar didahulukan, lalu pasar lain."""
    keys = [DEFAULT_KEY] + [k for k in all_keys() if k != DEFAULT_KEY]
    ids = []
    for key in keys:
        chart = (snap.get("charts") or {}).get(f"{key}|top-earning") or {}
        for item in (chart.get("items") or [])[:top_n]:
            if item[0] not in ids:
                ids.append(item[0])
    return ids


def catalog_hash(games):
    return hashlib.sha256(json.dumps(games, sort_keys=True).encode("utf-8")).hexdigest()


def collect_catalog_batch(client, uids, deadline):
    """Ambil katalog sampai batas waktu. Sisa antrean dilanjutkan run berikutnya."""

    def run_one(uid):
        if time.monotonic() > deadline:
            return uid, None, [], None, True
        try:
            entry, responses = fetch_catalog(client, uid, CATALOG_PASS_PAGES, CATALOG_PRODUCT_PAGES)
            return uid, entry, responses, None, False
        except (HttpError, ValueError, json.JSONDecodeError) as exc:
            return uid, None, [], f"catalog {uid}: {exc}", False

    with ThreadPoolExecutor(max_workers=3) as pool:
        results = list(pool.map(run_one, uids))
    fetched, sources, errors, remaining = {}, {}, [], []
    for uid, entry, responses, err, skipped in results:
        if skipped:
            remaining.append(uid)
        elif err:
            errors.append(err)
        else:
            fetched[str(uid)] = entry
            sources[str(uid)] = {"urls": [r.url for r in responses],
                                 "fetched_at": responses[0].fetched_at if responses else None}
    return fetched, sources, errors, remaining


def advance_catalog(client, data_dir, index, deadline, report):
    """Lanjutkan antrean katalog hari ini dan gabungkan dengan katalog terakhir."""
    queue = list(index.get("catalog_queue") or [])
    if not queue:
        return
    fetched, sources, errors, remaining = collect_catalog_batch(client, queue, deadline)
    report["errors"].extend(errors[:20])
    day = index.get("catalog_day")
    previous = store.latest_catalogs(data_dir, 1)
    prev = previous[0] if previous else {}
    games = dict(prev.get("games") or {})
    games.update(fetched)
    srcs = dict(prev.get("sources") or {})
    srcs.update(sources)
    content = catalog_hash(games)
    if content != prev.get("content_sha256"):
        store.save_catalog(data_dir, parse_date(day), {
            "schema": 1, "date": day, "at": iso(utcnow()), "games": games, "sources": srcs,
            "fx": index.get("fx"), "pending": len(remaining), "errors": errors[:20], "content_sha256": content,
        })
        report["saved"]["catalog"] = True
    report["saved"]["catalog_progress"] = len(remaining) != len(queue)
    report["catalog"] = {"queue": len(queue), "fetched": len(fetched), "errors": len(errors), "remaining": len(remaining)}
    index["catalog_queue"] = remaining
    if not remaining:
        index["catalog_checked_at"] = iso(utcnow())


def tracked_ids(snap):
    """Game yang dipantau tiap 5 menit: Top Earning ID & global (HP standar) + Top Playing Now."""
    order = []
    for key in ("id|high_end_phone|top-earning", "all|high_end_phone|top-earning", GLOBAL_SORT_KEY,
                "id|high_end_phone|top-trending", "id|high_end_phone|up-and-coming"):
        for item in ((snap.get("charts") or {}).get(key) or {}).get("items") or []:
            if item[0] not in order:
                order.append(item[0])
    return order[:LIVE_MAX_GAMES]


def append_live(live, at, playing, genre_of, tracked, window=LIVE_WINDOW_POINTS):
    live = live or {}
    t = list(live.get("t") or [])
    series = dict(live.get("g") or {})
    cats = dict(live.get("cat") or {})
    n_old = len(t)
    t.append(at)

    def pad(arr):
        arr = list(arr or [])
        if len(arr) < n_old:
            arr = [None] * (n_old - len(arr)) + arr
        return arr[-n_old:] if n_old else []

    ids = set(series) | {str(u) for u in tracked}
    for sid in ids:
        arr = pad(series.get(sid))
        arr.append(playing.get(int(sid)) if int(sid) in tracked else None)
        series[sid] = arr

    totals = {}
    for uid in tracked:
        v = playing.get(uid)
        if v is None:
            continue
        g = genre_of.get(uid) or "(tanpa genre)"
        totals[g] = totals.get(g, 0) + v
    for g in set(cats) | set(totals):
        arr = pad(cats.get(g))
        arr.append(totals.get(g))
        cats[g] = arr

    if len(t) > window:
        cut = len(t) - window
        t = t[cut:]
        series = {k: v[cut:] for k, v in series.items()}
        cats = {k: v[cut:] for k, v in cats.items()}
    series = {k: v for k, v in series.items() if any(x is not None for x in v)}
    cats = {k: v for k, v in cats.items() if any(x is not None for x in v)}
    return {"schema": 1, "t": t, "g": series, "cat": cats}


def collect_live(client, state_dir, snap, now):
    tracked_path = Path(state_dir) / "tracked.json"
    tracked = read_json(tracked_path, None)
    if snap is not None:
        tracked = {"ids": tracked_ids(snap),
                   "genre": {str(u): (snap["games"].get(str(u)) or {}).get("l1") or "" for u in tracked_ids(snap)}}
        write_json(tracked_path, tracked, compact=True)
    if not tracked or not tracked.get("ids"):
        return None, ["live: belum ada daftar game yang dipantau"]
    ids = [int(i) for i in tracked["ids"]]
    try:
        details, _ = fetch_games(client, ids)
    except (HttpError, ValueError, json.JSONDecodeError) as exc:
        return None, [f"live: {exc}"]
    playing = {uid: d.get("playing") for uid, d in details.items()}
    genre_of = {int(k): v for k, v in (tracked.get("genre") or {}).items()}
    live_path = Path(state_dir) / "live.json"
    live = append_live(read_json(live_path, None), iso(utcnow()), playing, genre_of, ids)
    write_json(live_path, live, compact=True)
    return live, []


def run(data_dir, state_dir, out_dir, repo=DEFAULT_REPO, force=None, now=None, skip_live=False):
    now = now or utcnow()
    started = time.monotonic()
    data_dir, state_dir, out_dir = Path(data_dir), Path(state_dir), Path(out_dir)
    for p in (data_dir, state_dir, out_dir):
        p.mkdir(parents=True, exist_ok=True)
    client = Client()
    index = store.load_index(data_dir)
    tiers = plan_tiers(index, now, force)
    report = {"at": iso(now), "tiers": tiers, "errors": [], "saved": {}}

    snap = None
    if tiers["hourly"]:
        snap, bundle = collect_hourly(client, now, repo)
        report["errors"].extend(snap["errors"])
        saved = store.save_hourly(data_dir, snap)
        report["saved"]["hourly"] = saved
        if saved:
            raw_dir = out_dir / "raw"
            write_json_gz(raw_dir / raw_asset_name(snap["hour"]), bundle)
            (out_dir / "release_tag.txt").write_text(release_tag(parse_iso(snap["hour"] + ":00:00Z")), encoding="utf-8")
        index["last_hourly"] = snap["hour"]
        index.setdefault("first_hour", snap["hour"])
        index["hours_saved"] = int(index.get("hours_saved") or 0) + (1 if saved else 0)
        existing = set(store.list_rollups(data_dir))
        first_dt = parse_iso(index["first_hour"] + ":00:00Z")
        closed = []
        for day in rollup.days_to_close(index, existing, now):
            snaps = rollup.snaps_for_day(data_dir, day)
            store.save_rollup(data_dir, rollup.build(day, snaps, first_dt, now))
            closed.append(day.isoformat())
        report["saved"]["rollups"] = closed

    if tiers["daily"]:
        base = snap or store.latest_hourly(data_dir)
        if base is None:
            report["errors"].append("daily: belum ada snapshot per jam")
        else:
            index["catalog_queue"] = catalog_targets(base)
            index["catalog_targets"] = len(index["catalog_queue"])
            index["catalog_day"] = wib_date(now).isoformat()
            index["last_catalog"] = index["catalog_day"]
            fx, _ = fetch_jisdor(client)
            if fx:
                index["fx"] = fx
            else:
                report["errors"].append("jisdor: tidak terbaca")
    advance_catalog(client, data_dir, index, started + CATALOG_BUDGET_S, report)

    if not skip_live:
        if snap is None:
            snap_for_live = None
        else:
            snap_for_live = snap
        live, errs = collect_live(client, state_dir, snap_for_live, now)
        report["errors"].extend(errs)
        if live:
            index["last_live"] = live["t"][-1]

    index["schema"] = 1
    index["last_run"] = iso(now)
    store.save_index(data_dir, index)
    report["http"] = client.stats()
    write_json(state_dir / "last_run.json", report)
    return report
