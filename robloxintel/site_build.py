"""Membangun folder situs (GitHub Pages): salin file statis + tulis JSON data."""

import shutil
from datetime import timedelta
from pathlib import Path
from statistics import median

from . import analysis, metrics, scoring, store
from .classify import CLASS_LABELS
from .config import (
    CONTEXT_GLOBAL_SORTS, CONTEXT_MARKETS, CONTEXT_SORTS, DATA_SIZE_WARN, DEFAULT_KEY, DEVICES, FACTS_DIR,
    GLOBAL_SORT_KEY, HISTORY_DAYS_SITE, LIVE_SITE_GAMES, MARKETS, SITE_SRC, SORT_LABELS, WIB, all_keys,
)
from .util import days_between, iso, parse_iso, read_json, read_json_gz, utcnow, write_json

SCORE_FORMULAS = {
    "opp": "Skor Peluang (0–100) = Σ(bobot × komponen ternormalisasi) ÷ Σ bobot × 100. Efisiensi memakai selisih peringkat pasar global (all); dominasi memakai 1 − HHI_norm; normalisasi Level-2 mengecualikan (tanpa sub-genre). Bobot dipilih analis (BUKAN FAKTA).",
    "fit": "Kecocokan Tim (0–100) dari rubrik tertulis: rata-rata berbobot 5 kriteria bernilai 1–5, lalu (nilai − 1) ÷ 4 × 100. Rubrik adalah penilaian analis (BUKAN FAKTA).",
    "combined": "Skor Gabungan = √(Skor Peluang × Kecocokan Tim). Rata-rata geometrik: kategori yang lemah di salah satu sisi ikut turun.",
    "lokal": "Selera lokal = log(1 + min(3, porsi berbobot pasar ÷ porsi berbobot global)) ÷ log(4).",
    "momentum": "Sebelum ada 14 hari data: porsi Top Trending + Up-and-Coming. Setelahnya: porsi berbobot 7 hari terakhir − 7 hari sebelumnya.",
}


def _game_table(snap, now):
    games = snap.get("games") or {}
    ranks = {}
    chart_ccu = {}
    sponsored = set()
    for key in all_keys():
        for uid, r in metrics.te_ranks(snap, key, 200).items():
            ranks.setdefault(str(uid), {})[key] = r
    votes = {}
    charts = snap.get("charts") or {}
    ordered_keys = sorted(charts, key=lambda k: (0 if k.startswith(DEFAULT_KEY + "|") else 1, k))
    for k in ordered_keys:
        chart = charts[k]
        for item in chart.get("items") or []:
            uid, c, up, down = item[0], item[1], item[2], item[3]
            sid = str(uid)
            if sid not in chart_ccu and c is not None:
                chart_ccu[sid] = c
            if up is not None and sid not in votes:
                votes[sid] = (up, down)
            if len(item) > 4 and item[4]:
                sponsored.add(sid)
    out = {}
    for uid, g in games.items():
        up, down = votes.get(uid, (None, None))
        ccu_val = g.get("playing") if g.get("playing") is not None else chart_ccu.get(uid)
        out[uid] = {
            "name": (g.get("name") or "").strip(),
            "place": g.get("place"),
            "creator": g.get("creator"),
            "creator_type": g.get("creator_type"),
            "verified": g.get("verified"),
            "l1": g.get("l1") or "",
            "l2": g.get("l2") or "",
            "max": g.get("max"),
            "created": g.get("created"),
            "updated": g.get("updated"),
            "age_days": round(days_between(now, parse_iso(g.get("created"))) or 0, 1) if g.get("created") else None,
            "upd_days": round(days_between(now, parse_iso(g.get("updated"))) or 0, 1) if g.get("updated") else None,
            "visits": g.get("visits"),
            "fav": g.get("fav"),
            "ccu": ccu_val,
            "like": round(up / (up + down), 4) if up is not None and down is not None and (up + down) else None,
            "ranks": ranks.get(uid, {}),
            "sponsored": uid in sponsored,
        }
    return out


def _sources(snap):
    out = {}
    for key, chart in (snap.get("charts") or {}).items():
        out[key] = {
            "urls": chart.get("urls"),
            "fetched_at": chart.get("fetched_at"),
            "sha256": chart.get("sha256"),
            "info": chart.get("info"),
            "applied": chart.get("applied"),
            "n": len(chart.get("items") or []),
            "duplicates": chart.get("duplicates", 0),
        }
    return out


def _context_charts(snap):
    charts = snap.get("charts") or {}
    keys = [f"{m}|{d}|{s}" for m, d in CONTEXT_MARKETS for s, _ in CONTEXT_SORTS]
    keys.extend(f"all|any|{s}" for s, _ in CONTEXT_GLOBAL_SORTS)
    out = {}
    for k in keys:
        c = charts.get(k)
        if not c:
            continue
        out[k] = {
            "display": c.get("display"),
            "applied": c.get("applied"),
            "fetched_at": c.get("fetched_at"),
            "urls": c.get("urls"),
            "uids": [item[0] for item in (c.get("items") or [])[:20]],
        }
    return out


def _quality(snap, index, rollups, today_hours, now, data_dir, health, catalogs=None, summaries=None):
    charts = snap.get("charts") or {}
    expected = snap.get("expected_charts") or len(charts)
    chart_ids = {item[0] for c in charts.values() for item in c.get("items") or []}
    missing_detail = sum(1 for uid in chart_ids if (snap["games"].get(str(uid)) or {}).get("missing_detail"))
    window = [r for r in rollups if r][-14:]
    got = sum(r.get("hours") or 0 for r in window) + today_hours[0]
    exp = sum(r.get("expected") or 0 for r in window) + today_hours[1]
    size = store.dir_size(data_dir)
    repo_bytes = (index["repo_kb"] * 1024) if index.get("repo_kb") is not None else size
    last_hourly = parse_iso(snap.get("at"))
    last_live = parse_iso(index.get("last_live")) if index.get("last_live") else None
    partial = [k for k, c in charts.items() if c.get("partial")]
    cat0 = catalogs[0] if catalogs else None
    cat_games = (cat0 or {}).get("games") or {}
    truncated_cat = sum(1 for g in cat_games.values() if g.get("passes_truncated") or g.get("products_truncated"))
    filtered_dummy = sum(s.get("n_filtered_dummy", 0) for s in (summaries or {}).values())
    sponsored_n = sum(1 for c in charts.values() for it in (c.get("items") or []) if len(it) > 4 and it[4])
    return {
        "completeness": {"got": got, "expected": exp, "ratio": round(got / exp, 4) if exp else None, "target": 0.95,
                         "first_hour": index.get("first_hour"), "built_at": iso(now)},
        "charts": {"ok": len(charts), "expected": expected, "partial": partial},
        "quality_flags": snap.get("quality_flags") or {},
        "catalog": {"targets": index.get("catalog_targets"), "pending": len(index.get("catalog_queue") or []),
                    "failed": len(index.get("catalog_failed") or []), "truncated": truncated_cat,
                    "filtered_dummy": filtered_dummy,
                    "date": (cat0 or {}).get("date"), "checked_at": index.get("catalog_checked_at")},
        "details": {"games": len(chart_ids), "missing_detail": missing_detail},
        "duplicates": sum(c.get("duplicates", 0) for c in charts.values()),
        "sponsored": sponsored_n,
        "errors": (snap.get("errors") or [])[:10],
        "run_errors": (health or {}).get("errors", [])[:10],
        "lag_hourly_min": round(days_between(now, last_hourly) * 1440, 1) if last_hourly else None,
        "lag_live_min": round(days_between(now, last_live) * 1440, 1) if last_live else None,
        "data_bytes": size,
        "repo_bytes": repo_bytes,
        "data_warn_bytes": DATA_SIZE_WARN,
        "http": (health or {}).get("http"),
    }


def _history(rollups, keys):
    dates = [r["date"] for r in rollups if r]
    out = {"dates": dates, "hours": [r.get("hours") for r in rollups if r],
           "expected": [r.get("expected") for r in rollups if r], "series": {}}
    for key in keys:
        genres = set()
        for r in rollups:
            if r and r.get("hours"):
                genres.update((((r.get("metrics") or {}).get("1") or {}).get(key) or {}).keys())
        series = {}
        for g in genres:
            ws, n50 = [], []
            for r in rollups:
                m = ((((r or {}).get("metrics") or {}).get("1") or {}).get(key) or {}).get(g) if r and r.get("hours") else None
                ws.append(None if not (r and r.get("hours")) else (m or {}).get("te_wshare", 0))
                n50.append(None if not (r and r.get("hours")) else (m or {}).get("te_n50", 0))
            series[g] = {"te_wshare": ws, "te_n50": n50}
        out["series"][key] = series
    return out


def _live_for_site(live, games):
    if not live or not live.get("t"):
        return {"t": [], "g": {}, "cat": {}, "names": {}}
    last = {k: next((x for x in reversed(v) if x is not None), 0) for k, v in (live.get("g") or {}).items()}
    top = sorted(last, key=lambda k: -last[k])[:LIVE_SITE_GAMES]
    return {
        "t": live["t"],
        "g": {k: live["g"][k] for k in top},
        "cat": live.get("cat") or {},
        "names": {k: (games.get(k) or {}).get("name", k) for k in top},
        "genre": {k: (games.get(k) or {}).get("l1", "") for k in top},
    }


def _charts_data(hourly_paths, live, keys):
    """Bangun data grafik faktual: seri per jam (48 jam terakhir) & kurva diurnal WIB (0..23)."""
    by_hour = {}
    for p in hourly_paths[-48:]:
        h_dt = store.hour_from_path(p)
        by_hour[h_dt] = p
    if by_hour:
        max_dt = max(by_hour)
        min_dt = max(min(by_hour), max_dt - timedelta(hours=47))
        grid = []
        cur = min_dt
        while cur <= max_dt:
            grid.append(cur)
            cur += timedelta(hours=1)
        snaps = [read_json_gz(by_hour[h]) if h in by_hour else None for h in grid]
    else:
        grid, snaps = [], []

    hourly_series = {}
    computed = [({k: metrics.compute(s, k, 1)["genres"] for k in keys} if s else None) for s in snaps]
    for key in keys:
        genres = set()
        for c in computed:
            if c:
                genres.update((c.get(key) or {}).keys())
        g_series = {}
        for g in sorted(genres):
            ws, n100 = [], []
            for c in computed:
                if c is None:
                    ws.append(None)
                    n100.append(None)
                else:
                    m = (c.get(key) or {}).get(g) or {}
                    ws.append(m.get("te_wshare", 0.0))
                    n100.append(m.get("te_n100", 0))
            g_series[g] = {"te_wshare": ws, "te_n100": n100}
        hourly_series[key] = g_series

    diurnal = {"hours": list(range(24)), "n": [0] * 24, "total": {"median": [None] * 24, "min": [None] * 24, "max": [None] * 24}, "cat": {}}
    if live and live.get("t"):
        t_list = live.get("t") or []
        cat_map = live.get("cat") or {}
        last_cat = {g: next((x for x in reversed(v) if x is not None), 0) for g, v in cat_map.items()}
        top_cats = sorted(last_cat, key=lambda g: -last_cat[g])[:8]
        tot_buckets = [[] for _ in range(24)]
        cat_buckets = {g: [[] for _ in range(24)] for g in top_cats}
        for i, ts in enumerate(t_list):
            dt = parse_iso(ts)
            if dt is None:
                continue
            wh = dt.astimezone(WIB).hour
            row_sum = 0
            any_val = False
            for g, arr in cat_map.items():
                v = arr[i] if i < len(arr) else None
                if v is not None:
                    row_sum += v
                    any_val = True
                    if g in cat_buckets:
                        cat_buckets[g][wh].append(v)
            if any_val:
                tot_buckets[wh].append(row_sum)
        diurnal["n"] = [len(b) for b in tot_buckets]
        for wh, b in enumerate(tot_buckets):
            if b:
                diurnal["total"]["median"][wh] = round(median(b))
                diurnal["total"]["min"][wh] = round(min(b))
                diurnal["total"]["max"][wh] = round(max(b))
        for g, buckets in cat_buckets.items():
            diurnal["cat"][g] = [round(median(b)) if b else None for b in buckets]

    return {
        "schema": 1,
        "hourly": {
            "hours": [iso(h) for h in grid],
            "present": [s is not None for s in snaps],
            "series": hourly_series,
        },
        "diurnal": diurnal,
    }


def _facts(status):
    official = read_json(Path(FACTS_DIR) / "official.json", {"facts": []})
    estimates = read_json(Path(FACTS_DIR) / "estimates.json", {"estimates": []})
    res = (status or {}).get("results") or {}
    for f in official["facts"]:
        f["status"] = res.get(f["id"], {"status": "belum_dicek"})
    for e in estimates["estimates"]:
        e["status"] = res.get(e["id"], {"status": "belum_dicek"})
    return {"official": official, "estimates": estimates, "checked_at": (status or {}).get("checked_at")}


def _summary(latest):
    """Ringkasan kecil untuk dicek cepat (dan untuk pemantauan), tanpa memuat latest.json besar."""
    d = latest.get("decision") or {}
    q = latest.get("quality") or {}
    return {
        "generated_at": latest.get("generated_at"),
        "snapshot_at": (latest.get("snapshot") or {}).get("at"),
        "basis": d.get("basis"),
        "pick": d.get("level1"),
        "pick_sub": d.get("level2"),
        "confidence": (d.get("confidence") or {}).get("level"),
        "gates": [{"id": g["id"], "pass": g["pass"], "value": g["value"]} for g in (d.get("confidence") or {}).get("gates", [])],
        "ranking": (d.get("ranking") or [])[:8],
        "sub_ranking": (d.get("sub_ranking") or [])[:8],
        "reasons": [r["text"] for r in d.get("reasons") or []],
        "actions": [a["text"] for a in d.get("actions") or []],
        "shop": [{k: s.get(k) for k in ("label", "kind", "games", "n_games", "median", "p25", "p75", "suggested")}
                 for s in ((d.get("plan") or {}).get("shop") or [])],
        "server_size": (d.get("plan") or {}).get("server_size"),
        "update_days": (d.get("plan") or {}).get("update_days"),
        "comparables": [(latest["games"].get(str(u)) or {}).get("name") for u in ((d.get("plan") or {}).get("comparables") or [])],
        "concepts": [{k: c.get(k) for k in ("name", "l2", "rank", "verdict", "reason")} for c in latest.get("concepts") or []],
        "alerts": [a["title"] for a in latest.get("alerts") or []],
        "quality": {k: q.get(k) for k in ("completeness", "charts", "catalog", "lag_hourly_min", "lag_live_min", "errors")},
    }


def build(data_dir, state_dir, site_out, repo, now=None):
    now = now or utcnow()
    data_dir, state_dir, site_out = Path(data_dir), Path(state_dir), Path(site_out)
    if site_out.exists():
        shutil.rmtree(site_out)
    shutil.copytree(SITE_SRC, site_out)
    out = site_out / "data"
    out.mkdir(parents=True, exist_ok=True)

    index = store.load_index(data_dir)
    snap = store.latest_hourly(data_dir)
    health = read_json(state_dir / "last_run.json", {})
    live = read_json(state_dir / "live.json", None)
    if live is None:
        live, _ = store.load_live_backup(data_dir)
    facts = _facts(read_json(data_dir / "facts_status.json", {}))
    freshness = {k: index.get(k) for k in ("first_hour", "last_hourly", "last_live", "last_catalog", "last_run", "hours_saved")}
    if live and live.get("t"):
        if not freshness.get("last_live") or live["t"][-1] > freshness["last_live"]:
            freshness["last_live"] = live["t"][-1]
    base = {
        "schema": 1,
        "generated_at": iso(now),
        "repo": repo,
        "markets": MARKETS,
        "devices": DEVICES,
        "default_key": DEFAULT_KEY,
        "sort_labels": SORT_LABELS,
        "facts": facts,
        "freshness": freshness,
        "fx": index.get("fx"),
    }
    write_json(out / "health.json", {"generated_at": iso(now), "freshness": base["freshness"], "last_run": health}, compact=True)
    if snap is None:
        base["status"] = "menunggu_data"
        write_json(out / "latest.json", base, compact=True)
        write_json(out / "live.json", _live_for_site(None, {}), compact=True)
        write_json(out / "history.json", {"dates": [], "series": {}}, compact=True)
        write_json(out / "catalog.json", {"games": {}, "blueprints": {}}, compact=True)
        write_json(out / "charts.json", _charts_data([], None, []), compact=True)
        return base

    rollup_dates = store.list_rollups(data_dir)[-HISTORY_DAYS_SITE:]
    rollups = [store.load_rollup(data_dir, d) for d in rollup_dates]
    catalogs = store.latest_catalogs(data_dir, 2)
    rubric = read_json(Path(FACTS_DIR) / "team_fit.json")
    concepts = read_json(Path(FACTS_DIR) / "concepts.json")
    hourly_paths = store.list_hourly_files(data_dir)
    hour_set = {store.hour_from_path(p).strftime("%Y-%m-%dT%H") for p in hourly_paths}
    first_hour = parse_iso(index["first_hour"] + ":00:00Z") if index.get("first_hour") else None
    today_hours = analysis.wib_today_hours(hour_set, now, first_hour)

    result = analysis.build(snap, rollups, today_hours, catalogs, rubric, concepts, base["freshness"], now)
    for by_key in result["scores"].values():
        for key_scores in by_key.values():
            for s in key_scores.values():
                s["fit_detail"] = {"scores": s["fit_detail"]["scores"], "rubric_key": s["fit_detail"]["rubric_key"]}
    games = _game_table(snap, now)

    latest = dict(base)
    latest.update({
        "status": "ok",
        "snapshot": {"at": snap["at"], "hour": snap["hour"], "archive": snap.get("archive")},
        "sources": _sources(snap),
        "global_sort_key": GLOBAL_SORT_KEY,
        "formulas": {**metrics.FORMULAS, **SCORE_FORMULAS},
        "components": scoring.COMPONENTS,
        "weight_sets": scoring.WEIGHT_SETS,
        "gates_config": scoring.GATES,
        "min_n": scoring.MIN_N,
        "seasonal": analysis.seasonal_calendar(),
        "rubric": rubric,
        "categories": result["categories"],
        "scores": result["scores"],
        "basis": result["basis"],
        "decision": result["decision"],
        "alerts": result["alerts"],
        "concepts": result["concepts"],
        "comparables": result["comparables"],
        "context_charts": _context_charts(snap),
        "overindex": result["overindex"],
        "overindex_ok": result["overindex_ok"],
        "l2_coverage": result["l2_coverage"],
        "games": games,
        "quality": _quality(snap, index, rollups, today_hours, now, data_dir, health, catalogs, result["summaries"]),
        "class_labels": CLASS_LABELS,
    })
    write_json(out / "latest.json", latest, compact=True)
    hist_keys = [DEFAULT_KEY, "all|high_end_phone", "ph|high_end_phone", "my|high_end_phone", "th|high_end_phone", "vn|high_end_phone", "id|low_end_phone"]
    write_json(out / "history.json", _history(rollups, hist_keys), compact=True)
    write_json(out / "summary.json", _summary(latest), compact=False)
    cat0 = catalogs[0] if catalogs else None
    cat_games_out = dict(result["summaries"])
    raw_cat_games = (cat0 or {}).get("games") or {}
    cat_sources = (cat0 or {}).get("sources") or {}
    for uid, summary in cat_games_out.items():
        raw_entry = raw_cat_games.get(uid) or {}
        src_entry = cat_sources.get(uid) or {}
        summary["passes_truncated"] = bool(raw_entry.get("passes_truncated"))
        summary["products_truncated"] = bool(raw_entry.get("products_truncated"))
        summary["fetched_at"] = src_entry.get("fetched_at")
    write_json(out / "catalog.json", {
        "date": (cat0 or {}).get("date"),
        "at": (cat0 or {}).get("at"),
        "checked_at": index.get("catalog_checked_at"),
        "targets": index.get("catalog_targets"),
        "pending": len(index.get("catalog_queue") or []),
        "failed": len(index.get("catalog_failed") or []),
        "sources": cat_sources,
        "games": cat_games_out,
        "blueprints": result["blueprints"],
        "price_changes": result["price_changes"],
    }, compact=True)
    write_json(out / "live.json", _live_for_site(live, games), compact=True)
    write_json(out / "charts.json", _charts_data(hourly_paths, live, all_keys()), compact=True)
    return latest
