"""Skor Peluang, Kecocokan Tim, uji sensitivitas, dan gerbang keyakinan.

Label:
- Komponen skor = HITUNGAN (dari metrik kategori).
- Bobot, rubrik kecocokan tim, ambang gerbang = BUKAN FAKTA (pilihan analis), dikunci
  di docs/aturan-keputusan.md.
"""

import math
import random
from datetime import timedelta

from .config import BLOCK_BOOTSTRAP_LEN, ROLLUP_MIN_HOURS, ROLLUP_MIN_RATIO
from .metrics import NO_SUBGENRE
from .util import parse_date

COMPONENTS = [
    ("uang", "Belanja (porsi berbobot Top Earning)"),
    ("efisiensi", "Belanja per pemain (selisih peringkat global)"),
    ("terbuka", "Ruang untuk game baru"),
    ("tidak_dominan", "Tidak dikuasai segelintir game (1 - HHI_norm)"),
    ("retensi", "Pemain kembali (Top Revisited)"),
    ("momentum", "Momentum"),
    ("lokal", "Selera lokal vs global"),
]

WEIGHT_SETS = {
    "seimbang": {"label": "Seimbang", "w": {"uang": 25, "efisiensi": 10, "terbuka": 20, "tidak_dominan": 15, "retensi": 10, "momentum": 10, "lokal": 10}},
    "uang": {"label": "Fokus uang", "w": {"uang": 40, "efisiensi": 20, "terbuka": 10, "tidak_dominan": 10, "retensi": 10, "momentum": 5, "lokal": 5}},
    "pemula": {"label": "Fokus pemula", "w": {"uang": 15, "efisiensi": 5, "terbuka": 30, "tidak_dominan": 25, "retensi": 10, "momentum": 10, "lokal": 5}},
}
DEFAULT_SET = "seimbang"

MIN_N = {1: 3, 2: 2}  # minimal game di Top Earning 1–100 agar kategori ikut diperingkat.

GATES = {
    "completeness": 0.95,
    "full_weeks": 2,
    "tau": 0.7,
    "top3_weeks": 3,
    "weeks_window": 4,
    "bootstrap_min_days": 7,
    "bootstrap_days": 14,
    "bootstrap_n": 500,
    "weight_sets_hold": 2,
    "eval_days": 7,
}


def _minmax(values):
    vals = [v for v in values.values() if v is not None]
    if not vals:
        return {k: 0.5 for k in values}
    lo, hi = min(vals), max(vals)
    if hi - lo < 1e-12:
        return {k: 0.5 for k in values}
    return {k: (0.5 if v is None else (v - lo) / (hi - lo)) for k, v in values.items()}


def raw_components(genres, local_ref=None, momentum=None, eff_ref=None):
    """Nilai mentah tiap komponen per kategori (sebelum normalisasi)."""
    out = {}
    for g, m in genres.items():
        ref = (local_ref or {}).get(g) or {}
        ref_share = ref.get("te_wshare")
        share = m.get("te_wshare") or 0.0
        if local_ref is None:
            lokal = None
        else:
            ratio = (share / ref_share) if ref_share else (3.0 if share > 0 else 1.0)
            lokal = math.log1p(min(3.0, ratio)) / math.log1p(3.0)
        mom = (momentum or {}).get(g) if momentum is not None else m.get("trend_share")
        eff_val = ((eff_ref.get(g) or {}).get("eff_gap")) if eff_ref is not None else m.get("eff_gap")
        dom = m.get("hhi_norm")
        if dom is None:
            dom = m.get("top3_conc")
        out[g] = {
            "uang": share,
            "efisiensi": eff_val,
            "terbuka": m.get("new_share_s"),
            "tidak_dominan": None if dom is None else 1.0 - dom,
            "retensi": m.get("rev_share") or 0.0,
            "momentum": mom,
            "lokal": lokal,
        }
    return out


def normalized(raw):
    genres = list(raw)
    norm = {g: {} for g in genres}
    for cid, _ in COMPONENTS:
        col = _minmax({g: raw[g][cid] for g in genres})
        for g in genres:
            norm[g][cid] = round(col[g], 4)
    return norm


def opportunity(norm, weights):
    total = sum(weights.values()) or 1
    return {g: round(100.0 * sum(c[k] * w for k, w in weights.items()) / total, 2) for g, c in norm.items()}


def eligible(genres, level):
    return {
        g: m for g, m in genres.items()
        if (m.get("te_n100") or 0) >= MIN_N[level]
        and (level != 2 or not g.endswith(NO_SUBGENRE))
    }


def team_fit(rubric, genre_label_value, level):
    """Skor kecocokan tim 0–100 dari rubrik tertulis (BUKAN FAKTA)."""
    crit = rubric["criteria"]
    l1 = genre_label_value.split(" › ")[0]
    base = rubric["genres"].get(l1) or rubric["default"]
    scores = dict(base["scores"])
    notes = dict(base.get("notes") or {})
    source = l1 if l1 in rubric["genres"] else "default"
    if level == 2 and genre_label_value in rubric.get("subgenres", {}):
        sub = rubric["subgenres"][genre_label_value]
        scores.update(sub.get("scores") or {})
        notes.update(sub.get("notes") or {})
        source = genre_label_value
    total_w = sum(c["weight"] for c in crit)
    value = sum(scores[c["id"]] * c["weight"] for c in crit) / total_w
    return {"fit": round((value - 1) / 4 * 100, 1), "scores": scores, "notes": notes, "rubric_key": source}


def combined(opp, fit):
    if opp is None or fit is None:
        return None
    return round(math.sqrt(max(0.0, opp) * max(0.0, fit)), 2)


def score_all(genres, level, rubric, local_ref=None, momentum=None, eff_ref=None):
    """Skor untuk semua kategori yang memenuhi syarat sampel."""
    elig = eligible(genres, level)
    if not elig:
        return {}
    raw = raw_components(elig, local_ref, momentum, eff_ref=eff_ref)
    norm = normalized(raw)
    by_set = {sid: opportunity(norm, ws["w"]) for sid, ws in WEIGHT_SETS.items()}
    out = {}
    for g in elig:
        tf = team_fit(rubric, g, level)
        opp = {sid: by_set[sid][g] for sid in WEIGHT_SETS}
        out[g] = {
            "raw": {k: (None if v is None else round(v, 4)) for k, v in raw[g].items()},
            "norm": norm[g],
            "opp": opp,
            "fit": tf["fit"],
            "fit_detail": tf,
            "combined": {sid: combined(opp[sid], tf["fit"]) for sid in WEIGHT_SETS},
        }
    return out


def ranking(scored, set_id=DEFAULT_SET):
    return sorted(scored, key=lambda g: (-(scored[g]["combined"][set_id] or 0), g))


def sensitivity(scored):
    tops = {sid: (ranking(scored, sid)[0] if scored else None) for sid in WEIGHT_SETS}
    base = tops.get(DEFAULT_SET)
    holds = sum(1 for t in tops.values() if t == base)
    return {"tops": tops, "base": base, "holds": holds, "of": len(WEIGHT_SETS),
            "pass": base is not None and holds >= GATES["weight_sets_hold"]}


def kendall_tau(order_a, order_b):
    common = [x for x in order_a if x in order_b]
    n = len(common)
    if n < 2:
        return None
    pos_b = {x: i for i, x in enumerate(order_b)}
    conc = disc = 0
    for i in range(n):
        for j in range(i + 1, n):
            a = common[i]
            b = common[j]
            if pos_b[a] < pos_b[b]:
                conc += 1
            else:
                disc += 1
    return round((conc - disc) / (n * (n - 1) / 2), 4)


def is_full_day(r):
    """Syarat hari penuh: >=18 jam dan >=75% jam yang diharapkan."""
    if not r or not r.get("hours"):
        return False
    exp = r.get("expected") or 24
    comp = r.get("completeness") if r.get("completeness") is not None else (r["hours"] / exp if exp else 0.0)
    return r["hours"] >= ROLLUP_MIN_HOURS and comp >= ROLLUP_MIN_RATIO


def mean_genres(rollups, key, level):
    """Rata-rata tertimbang jam dari rollup harian untuk satu pasar|perangkat."""
    from .metrics import ZERO_FILL, WHEN_PRESENT

    days = [r for r in rollups if r and r.get("hours")]
    if not days:
        return {}
    weights = [max(1, r.get("hours") or 1) for r in days]
    total_w = sum(weights)
    genres = set()
    for r in days:
        genres.update(((r.get("metrics") or {}).get(str(level)) or {}).get(key, {}).keys())
    out = {}
    for g in genres:
        rows = [((r["metrics"].get(str(level)) or {}).get(key) or {}).get(g) for r in days]
        present_n = sum(1 for x in rows if x)
        m = {}
        for f in ZERO_FILL:
            m[f] = round(sum(((x or {}).get(f) or 0) * w for x, w in zip(rows, weights)) / total_w, 4)
        for f in WHEN_PRESENT:
            pairs = [(x[f], w) for x, w in zip(rows, weights) if x and x.get(f) is not None]
            pw = sum(w for _, w in pairs)
            m[f] = round(sum(v * w for v, w in pairs) / pw, 4) if pw else None
        m["days_present"] = present_n
        out[g] = m
    return out


def momentum_from_rollups(rollups, key, level):
    """Perubahan porsi berbobot: rata-rata 7 hari terakhir − 7 hari sebelumnya (poin)."""
    days = [r for r in rollups if r and r.get("hours")]
    if len(days) < 8:
        return None
    recent = mean_genres(days[-7:], key, level)
    prev = mean_genres(days[-14:-7], key, level)
    genres = set(recent) | set(prev)
    return {g: round((recent.get(g, {}).get("te_wshare") or 0) - (prev.get(g, {}).get("te_wshare") or 0), 4) for g in genres}


def weekly_groups(rollups):
    """Kelompokkan rollup ke minggu Senin–Minggu (WIB). Hanya minggu lengkap 7 hari penuh."""
    weeks = {}
    for r in rollups:
        if not is_full_day(r):
            continue
        d = parse_date(r["date"])
        monday = d - timedelta(days=d.weekday())
        weeks.setdefault(monday, []).append(r)
    full = [(m, sorted(v, key=lambda x: x["date"])) for m, v in sorted(weeks.items()) if len(v) == 7]
    return full


def _moving_blocks(seq, block_len, target_len, rng):
    """Ambil blok berurutan dengan panjang `block_len`, jaga urutan waktu dalam tiap blok."""
    n_seq = len(seq)
    if n_seq <= 1 or target_len <= 0:
        return list(seq[:target_len])
    b = min(block_len, n_seq)
    max_start = n_seq - b
    out = []
    while len(out) < target_len:
        start = rng.randint(0, max_start) if max_start > 0 else 0
        out.extend(seq[start : start + b])
    return out[:target_len]


def bootstrap_gap(rollups, key, level, rubric, local_ref_fn, first, second, n=None, seed=7, use_momentum=False, eff_ref_fn=None):
    """Stratified moving-block bootstrap per hari: rentang 95% selisih skor gabungan #1 − #2."""
    n = n or GATES["bootstrap_n"]
    days = [r for r in rollups if r and r.get("hours")][-GATES["bootstrap_days"]:]
    if len(days) < GATES["bootstrap_min_days"]:
        return None
    rng = random.Random(seed)
    diffs = []
    stratified = bool(use_momentum and len(days) >= 14)
    for _ in range(n):
        if stratified:
            prev_half = _moving_blocks(days[-14:-7], BLOCK_BOOTSTRAP_LEN, 7, rng)
            recent_half = _moving_blocks(days[-7:], BLOCK_BOOTSTRAP_LEN, 7, rng)
            sample = prev_half + recent_half
            mom = momentum_from_rollups(sample, key, level)
        else:
            sample = _moving_blocks(days, BLOCK_BOOTSTRAP_LEN, len(days), rng)
            mom = None
        genres = mean_genres(sample, key, level)
        eff_ref = eff_ref_fn(sample) if eff_ref_fn is not None else None
        scored = score_all(genres, level, rubric, local_ref_fn(sample), mom, eff_ref=eff_ref)
        a = (scored.get(first) or {}).get("combined", {}).get(DEFAULT_SET)
        b = (scored.get(second) or {}).get("combined", {}).get(DEFAULT_SET)
        if a is None or b is None:
            continue
        diffs.append(a - b)
    if len(diffs) < n * 0.5:
        return None
    diffs.sort()
    lo = diffs[int(0.025 * (len(diffs) - 1))]
    hi = diffs[int(0.975 * (len(diffs) - 1))]
    return {"low": round(lo, 2), "high": round(hi, 2), "n": len(diffs), "days": len(days)}
