"""Rata-rata harian per tanggal WIB dari snapshot per jam."""

from datetime import timedelta

from . import metrics
from .config import all_keys
from .store import load_hourly
from .util import hour_bucket, parse_iso, utcnow, wib_date, wib_day_utc_hours


def expected_hours(day, first_hour_dt, now=None):
    """Jumlah jam yang seharusnya terkumpul pada tanggal WIB `day`."""
    now = now or utcnow()
    hours = wib_day_utc_hours(day)
    first_bucket = first_hour_dt.replace(minute=0, second=0, microsecond=0) if first_hour_dt else None
    count = 0
    for h in hours:
        if first_bucket and h < first_bucket:
            continue
        if h > now:
            continue
        count += 1
    return count


def build(day, snaps, first_hour_dt=None, now=None):
    snaps = sorted(snaps, key=lambda s: s["hour"])
    out_metrics = {"1": {}, "2": {}}
    for key in all_keys():
        for level in (1, 2):
            per_hour = [metrics.compute(s, key, level) for s in snaps]
            out_metrics[str(level)][key] = metrics.average(per_hour)["genres"]
    games = {}
    meta = {}
    for key in all_keys():
        acc = {}
        for s in snaps:
            for uid, rank in metrics.te_ranks(s, key).items():
                a = acc.setdefault(uid, [0, 0])
                a[0] += rank
                a[1] += 1
                g = (s.get("games") or {}).get(str(uid)) or {}
                meta[str(uid)] = [g.get("name") or "", g.get("l1") or "", g.get("l2") or ""]
        games[key] = {str(uid): [round(a[0] / a[1], 2), a[1]] for uid, a in acc.items()}
    return {
        "schema": 1,
        "date": day.isoformat(),
        "hours": len(snaps),
        "expected": expected_hours(day, first_hour_dt, now),
        "hour_list": [s["hour"] for s in snaps],
        "metrics": out_metrics,
        "games": games,
        "game_meta": meta,
    }


def snaps_for_day(data_dir, day):
    snaps = []
    for h in wib_day_utc_hours(day):
        s = load_hourly(data_dir, h)
        if s:
            snaps.append(s)
    return snaps


def days_to_close(index, existing, now=None):
    """Tanggal WIB yang sudah lewat, belum punya rollup, dan file jamnya masih ada di checkout."""
    now = now or utcnow()
    first = parse_iso((index.get("first_hour") or "") + ":00:00Z") if index.get("first_hour") else None
    if not first:
        return []
    today = wib_date(now)
    start = max(wib_date(first), today - timedelta(days=2))
    out = []
    d = start
    while d < today:
        if d.isoformat() not in existing:
            out.append(d)
        d += timedelta(days=1)
    return out


def bucket_label(dt):
    return hour_bucket(dt)
