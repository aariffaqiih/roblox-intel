"""Rata-rata harian per tanggal WIB dari snapshot per jam."""

from datetime import timedelta

from . import metrics
from .config import ROLLUP_MIN_HOURS, ROLLUP_MIN_RATIO, all_keys
from .store import load_hourly, load_rollup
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
    exp = expected_hours(day, first_hour_dt, now)
    comp = round(len(snaps) / exp, 4) if exp else 0.0
    return {
        "schema": 1,
        "date": day.isoformat(),
        "hours": len(snaps),
        "expected": exp,
        "completeness": comp,
        "full_day": len(snaps) >= ROLLUP_MIN_HOURS and comp >= ROLLUP_MIN_RATIO,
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


def days_to_close(index, existing, now=None, data_dir=None):
    """Tanggal WIB yang sudah lewat dan belum lengkap rollup-nya dalam 7 hari terakhir."""
    now = now or utcnow()
    first = parse_iso((index.get("first_hour") or "") + ":00:00Z") if index.get("first_hour") else None
    if not first:
        return []
    today = wib_date(now)
    start = max(wib_date(first), today - timedelta(days=7))
    out = []
    d = start
    while d < today:
        iso_d = d.isoformat()
        if iso_d not in existing:
            out.append(d)
        elif data_dir is not None:
            prev = load_rollup(data_dir, iso_d) or {}
            prev_h = prev.get("hours") or 0
            prev_exp = prev.get("expected") or 0
            if prev_h < prev_exp and len(snaps_for_day(data_dir, d)) > prev_h:
                out.append(d)
        d += timedelta(days=1)
    return out


def bucket_label(dt):
    return hour_bucket(dt)
