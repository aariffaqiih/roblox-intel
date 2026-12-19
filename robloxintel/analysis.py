"""Mengubah data mentah menjadi keputusan, alasan, langkah, peringatan, dan rencana aksi."""

from statistics import median

from . import metrics, scoring
from .classify import CLASS_LABELS, blueprint, nearest_price_point, summarize_catalog
from .config import DEFAULT_KEY, all_keys, device_name, market_name
from .util import days_between, parse_date, parse_iso, rnd, wib_date

# Kalender musiman (BUKAN FAKTA, perkiraan analis). Format (bulan-hari mulai, bulan-hari selesai, label).
SEASONAL = [
    ("12-15", "01-10", "Libur Natal, Tahun Baru, dan libur semester sekolah (perkiraan)"),
    ("06-20", "07-15", "Libur kenaikan kelas (perkiraan)"),
]
# Jendela Ramadan & Idulfitri Indonesia (perkiraan kalender lunar, BUKAN FAKTA).
SEASONAL_DATES = [
    ("2026-02-18", "2026-03-31", "Ramadan & libur Idulfitri Indonesia 2026 (perkiraan)"),
    ("2027-02-07", "2027-03-20", "Ramadan & libur Idulfitri Indonesia 2027 (perkiraan)"),
    ("2028-01-28", "2028-03-09", "Ramadan & libur Idulfitri Indonesia 2028 (perkiraan)"),
]

L_FACT, L_CALC, L_EST = "FAKTA", "HITUNGAN", "BUKAN FAKTA"


def _med(values):
    values = [v for v in values if v is not None]
    return median(values) if values else None


def is_seasonal(day):
    iso_d = day.isoformat()
    for start, end, label in SEASONAL_DATES:
        if start <= iso_d <= end:
            return label
    md = day.strftime("%m-%d")
    for start, end, label in SEASONAL:
        if start <= end:
            if start <= md <= end:
                return label
        elif md >= start or md <= end:
            return label
    return None


def pct(x, digits=1):
    if x is None:
        return "–"
    return f"{x * 100:.{digits}f}%".replace(".", ",")


def evaluation_genres(snap, rollups, key, level, use_rollups):
    if use_rollups:
        return scoring.mean_genres(rollups, key, level)
    return metrics.compute(snap, key, level)["genres"]


def all_scores(categories, rollups, rubric, use_momentum):
    out = {"1": {}, "2": {}}
    for level in (1, 2):
        for key in all_keys():
            market, device = key.split("|")
            global_cats = categories[str(level)].get(f"all|{device}")
            ref = None if market == "all" else global_cats
            mom = scoring.momentum_from_rollups(rollups, key, level) if use_momentum else None
            out[str(level)][key] = scoring.score_all(
                categories[str(level)][key], level, rubric, ref, mom, eff_ref=global_cats
            )
    return out


def comparables(snap, level, key, limit=10):
    games = snap.get("games") or {}
    out = {}
    for item in metrics.chart_items(snap, key, "top-earning"):
        if len(item) > 4 and item[4]:
            continue
        g = metrics.genre_label(games.get(str(item[0])), level)
        lst = out.setdefault(g, [])
        if len(lst) < limit:
            lst.append(item[0])
    return out


def confidence(snap, rollups_all, today_hours, scores_default, pick1, order1, rubric, eval_days, sens,
               pick2=None, order2=None, sens2=None):
    gates = []
    window = [r for r in rollups_all if r][-14:]
    got = sum(r.get("hours") or 0 for r in window) + today_hours[0]
    exp = sum(r.get("expected") or 0 for r in window) + today_hours[1]
    comp = (got / exp) if exp else None
    gates.append({
        "id": "completeness", "title": "Kelengkapan data",
        "value": pct(comp), "target": "≥95% snapshot per jam (14 hari terakhir)",
        "pass": comp is not None and comp >= scoring.GATES["completeness"],
        "detail": f"{got} dari {exp} jam terkumpul.",
    })
    complete = [r for r in rollups_all if r and r.get("hours")]
    weeks = scoring.weekly_groups(complete)
    full_days = sum(1 for r in complete if scoring.is_full_day(r))
    gates.append({
        "id": "full_weeks", "title": "Siklus mingguan",
        "value": f"{len(weeks)} minggu penuh", "target": "≥2 minggu Senin–Minggu WIB (masing-masing 7 hari ≥18 jam & ≥75%)",
        "pass": len(weeks) >= scoring.GATES["full_weeks"],
        "detail": f"{full_days} hari penuh dari {len(complete)} hari data harian.",
    })
    tau, top3 = None, 0
    week_tops = []
    recent_weeks = weeks[-scoring.GATES["weeks_window"]:]
    device = DEFAULT_KEY.split("|")[1]
    for monday, week in recent_weeks:
        upto = [r for r in complete if r["date"] <= week[-1]["date"]]
        mom_w = scoring.momentum_from_rollups(upto, DEFAULT_KEY, 1) if len(upto) >= 14 else None
        ref_w = scoring.mean_genres(week, "all|" + device, 1)
        sc = scoring.score_all(scoring.mean_genres(week, DEFAULT_KEY, 1), 1, rubric,
                               ref_w, mom_w, eff_ref=ref_w)
        week_tops.append(scoring.ranking(sc))
    if len(week_tops) >= 2:
        tau = scoring.kendall_tau(week_tops[-2], week_tops[-1])
    top3 = sum(1 for order in week_tops if pick1 in order[:3])
    gates.append({
        "id": "stability", "title": "Stabilitas urutan",
        "value": "–" if tau is None else f"tau {tau:.2f}; 3 besar {top3}/{len(week_tops)} minggu".replace(".", ","),
        "target": "tau ≥0,70 dan pilihan #1 di 3 besar ≥3 dari 4 minggu",
        "pass": tau is not None and tau >= scoring.GATES["tau"] and top3 >= scoring.GATES["top3_weeks"],
        "detail": "Butuh minimal 3 minggu penuh." if len(week_tops) < 3 else "",
    })
    boot = None
    if pick1 and len(order1) > 1:
        boot = scoring.bootstrap_gap(
            complete, DEFAULT_KEY, 1, rubric,
            lambda sample: scoring.mean_genres(sample, "all|" + device, 1),
            pick1, order1[1], use_momentum=(len(complete) >= 14),
            eff_ref_fn=lambda sample: scoring.mean_genres(sample, "all|" + device, 1))
    gates.append({
        "id": "separation", "title": "Selisih nyata #1 vs #2 (Level-1)",
        "value": "–" if boot is None else f"{boot['low']} s/d {boot['high']} poin".replace(".", ","),
        "target": "Rentang 95% (moving-block bootstrap blok 3 hari) selisih skor tidak menyentuh 0",
        "pass": bool(boot) and boot["low"] > 0,
        "detail": "Butuh ≥7 hari data harian." if boot is None else f"{boot['n']} resample dari {boot['days']} hari.",
    })
    gates.append({
        "id": "weights", "title": "Sensitivitas bobot (Level-1)",
        "value": f"{sens['holds']}/{sens['of']} set bobot", "target": "Pilihan #1 tetap #1 di ≥2 dari 3 set bobot",
        "pass": sens["pass"], "detail": ", ".join(f"{scoring.WEIGHT_SETS[k]['label']}: {v}" for k, v in sens["tops"].items()),
    })
    if pick2 and len(order2 or []) > 1:
        boot2 = scoring.bootstrap_gap(
            complete, DEFAULT_KEY, 2, rubric,
            lambda sample: scoring.mean_genres(sample, "all|" + device, 2),
            pick2, order2[1], use_momentum=(len(complete) >= 14),
            eff_ref_fn=lambda sample: scoring.mean_genres(sample, "all|" + device, 2))
        gates.append({
            "id": "separation_l2", "title": "Selisih nyata sub-genre #1 vs #2",
            "value": "–" if boot2 is None else f"{boot2['low']} s/d {boot2['high']} poin".replace(".", ","),
            "target": "Rentang 95% selisih skor sub-genre tidak menyentuh 0",
            "pass": bool(boot2) and boot2["low"] > 0,
            "detail": "Butuh ≥7 hari data harian." if boot2 is None else f"{boot2['n']} resample dari {boot2['days']} hari.",
        })
    if sens2 is not None and len(order2 or []) > 1:
        gates.append({
            "id": "weights_l2", "title": "Sensitivitas bobot sub-genre",
            "value": f"{sens2['holds']}/{sens2['of']} set bobot", "target": "Sub-genre #1 tetap #1 di ≥2 dari 3 set bobot",
            "pass": sens2["pass"], "detail": ", ".join(
                f"{scoring.WEIGHT_SETS[k]['label']}: {(v or '').split(metrics.SEP)[-1]}" for k, v in sens2["tops"].items()
            ),
        })
    seasonal_days = [d for d in eval_days if is_seasonal(d)]
    gates.append({
        "id": "seasonal", "title": "Efek musim",
        "value": f"{len(seasonal_days)} dari {len(eval_days)} hari evaluasi masuk masa libur",
        "target": "Jendela evaluasi di luar masa libur & Ramadan/Idulfitri",
        "pass": not seasonal_days,
        "detail": (is_seasonal(seasonal_days[0]) + " (kalender perkiraan, BUKAN FAKTA)") if seasonal_days else "",
    })
    hard_ids = ("completeness", "full_weeks", "separation", "weights", "separation_l2", "weights_l2")
    hard = [g for g in gates if g["id"] in hard_ids]
    soft = [g for g in gates if g["id"] in ("stability", "seasonal")]
    if not all(g["pass"] for g in hard):
        level = "Rendah"
    elif not all(g["pass"] for g in soft):
        level = "Sedang"
    else:
        level = "Tinggi"
    return {"level": level, "gates": gates}


def reasons(cat, score, key, genre, n_te, fit_detail, rubric, level=1, parent_summary=None):
    m, d = key.split("|")
    where = f"Top Earning {market_name(m)} ({device_name(d)})"
    conc = cat.get("hhi_norm") if cat.get("hhi_norm") is not None else cat.get("top3_conc")
    conc_label = "indeks dominasi HHI" if cat.get("hhi_norm") is not None else "bobot tiga game teratas"
    extra = f" ({parent_summary})" if parent_summary else ""
    out = [
        {"text": f"{genre} menempati {cat.get('te_n50', 0):g} dari 50 posisi teratas {where}. Porsi berbobot posisinya {pct(cat.get('te_wshare'))}{extra}.",
         "label": L_CALC, "fields": ["te_n50", "te_wshare"]},
        {"text": f"{cat.get('new180_n', 0):g} dari {cat.get('te_n100', 0):g} game {genre} di Top Earning 1–100 berumur ≤180 hari. "
                 f"{cat.get('creators', 0):g} kreator berbeda; {conc_label} {pct(conc)}.",
         "label": L_CALC, "fields": ["new180_n", "creators", "hhi_norm" if cat.get("hhi_norm") is not None else "top3_conc"]},
    ]
    crit = {c["id"]: c["label"] for c in rubric["criteria"]}
    strong = sorted(fit_detail["scores"].items(), key=lambda kv: -kv[1])[:2]
    weak = sorted(fit_detail["scores"].items(), key=lambda kv: kv[1])[:1]
    fit_txt = f"{fit_detail['fit']:.1f}".replace(".", ",")
    if fit_txt.endswith(",0"):
        fit_txt = fit_txt[:-2]
    txt = (f"Kecocokan tim untuk {genre}: {fit_txt}/100. Ringan di " + " dan ".join(crit[k].lower() for k, _ in strong)
           + f"; paling berat di {crit[weak[0][0]].lower()}.")
    note = fit_detail["notes"].get(weak[0][0]) or fit_detail["notes"].get(strong[0][0])
    if note:
        txt += " " + note
    out.append({"text": txt, "label": L_EST, "fields": ["fit"]})
    return out


def shop_recommendation(bp, top=4):
    if not bp:
        return []
    out = []
    for c in bp["classes"]:
        if c["cls"] in ("lainnya", "donasi", "hadiah"):
            continue
        stat = c["product"] if (c["product"] and (not c["pass"] or c["product"]["n"] >= c["pass"]["n"])) else c["pass"]
        if not stat:
            continue
        kind = "developer product (beli berulang)" if stat is c["product"] else "game pass (beli sekali)"
        out.append({
            "cls": c["cls"], "label": c["label"], "share": c["share"], "games": c["games"], "n_games": bp["n_games"],
            "gift_games": c.get("gift_games", 0), "gift_share": c.get("gift_share", 0),
            "kind": kind, "median": stat["median"], "p25": stat["p25"], "p75": stat["p75"],
            "n_prices": stat["n"], "n_items": stat.get("n_items", stat["n"]),
            "suggested": nearest_price_point(stat["median"]), "examples": c["examples"][:3],
        })
        if len(out) >= top:
            break
    return out


def catalog_summaries(catalog):
    if not catalog:
        return {}
    return {uid: summarize_catalog(entry) for uid, entry in (catalog.get("games") or {}).items()}


def blueprints(comps, summaries):
    out = {}
    for level, by_key in comps.items():
        for key, by_genre in by_key.items():
            for genre, uids in by_genre.items():
                rows = [summaries[str(u)] for u in uids if str(u) in summaries]
                if not rows:
                    continue
                bp = blueprint(rows)
                for c in bp["classes"]:
                    c["examples"] = c["examples"][:3]
                out.setdefault(level, {}).setdefault(key, {})[genre] = bp
    return out


def price_changes(cat_new, cat_old, uids):
    if not cat_new or not cat_old:
        return []
    changes = []
    for uid in uids:
        a = (cat_new.get("games") or {}).get(str(uid))
        b = (cat_old.get("games") or {}).get(str(uid))
        if not a or not b:
            continue
        old = {(kind, row[0]): row for kind in ("passes", "products") for row in b.get(kind) or []}
        for kind in ("passes", "products"):
            for row in a.get(kind) or []:
                prev = old.get((kind, row[0]))
                if prev is None and row[3]:
                    changes.append({"uid": uid, "name": row[1], "kind": kind, "old": None, "new": row[2], "type": "baru"})
                elif prev is not None and prev[2] != row[2]:
                    changes.append({"uid": uid, "name": row[1], "kind": kind, "old": prev[2], "new": row[2], "type": "harga"})
    return changes


def l2_coverage(snap, key=DEFAULT_KEY):
    """Proporsi game di Top Earning 1–100 yang tidak mengisi sub-genre (genre_l2 kosong)."""
    games = snap.get("games") or {}
    acc = {}
    for item in metrics.chart_items(snap, key, "top-earning")[:100]:
        g = games.get(str(item[0])) or {}
        l1 = g.get("l1") or metrics.NO_GENRE
        row = acc.setdefault(l1, [0, 0])
        row[0] += 1
        if not g.get("l2"):
            row[1] += 1
    return {
        l1: {"total": tot, "missing": miss, "ratio": round(miss / tot, 4) if tot else 0.0}
        for l1, (tot, miss) in acc.items()
    }


def build_alerts(ctx):
    alerts = []
    now = ctx["now"]
    snap = ctx["snap"]
    lag_d = days_between(now, parse_iso(snap.get("at")))
    if lag_d is not None and lag_d * 24 > 2:
        alerts.append({"level": "kualitas", "title": "Data per jam terlambat",
                       "detail": f"Snapshot terakhir {lag_d * 24:.1f} jam lalu.".replace(".", ","),
                       "action": "Buka tab Actions di GitHub. Periksa run terakhir yang gagal atau jadwal yang dimatikan.",
                       "label": L_CALC})
    missing = [k for k in (f"{DEFAULT_KEY}|top-earning", "all|high_end_phone|top-earning")
               if not metrics.chart_items(snap, k.rsplit("|", 1)[0], "top-earning")]
    if missing:
        alerts.append({"level": "kualitas", "title": "Chart utama gagal diambil di snapshot terakhir",
                       "detail": "Tidak ada data: " + ", ".join(missing) + ". Perbandingan yang memakai chart ini ditunda.",
                       "action": "Biasanya pulih di run berikutnya. Bila berulang, cek galat di halaman Sumber & Metode.",
                       "label": L_CALC})
    games = snap.get("games") or {}
    te = metrics.chart_items(snap, DEFAULT_KEY, "top-earning")
    young = []
    for i, item in enumerate(te[:50]):
        if len(item) > 4 and item[4]:
            continue
        g = games.get(str(item[0])) or {}
        age = days_between(now, parse_iso(g.get("created")))
        if age is not None and age <= 60:
            ccu_val = g.get("playing") if g.get("playing") is not None else (item[1] or 0)
            young.append((i + 1, item[0], age, g, ccu_val or 0))
    indie_young = [y for y in young if y[4] <= 50000 or y[3].get("creator_type") == "User"]
    chosen_young = (indie_young[:1] + [y for y in young if y not in indie_young[:1]])[:2]
    for rank, uid, age, g, ccu_val in chosen_young:
        scale = "skala besar" if ccu_val > 50000 else "skala terjangkau"
        ctype = g.get("creator_type") or "Creator"
        alerts.append({"level": "peluang", "title": f"Game berumur {age:.0f} hari di peringkat {rank} Top Earning Indonesia ({scale})",
                       "detail": f"{g.get('name')} — {g.get('l1') or '?'}{(' › ' + g['l2']) if g.get('l2') else ''}. CCU global {ccu_val:,} · {ctype} · server {g.get('max')}.".replace(",", "."),
                       "action": "Mainkan 10 menit di HP. Catat aksi inti dalam 3 menit pertama; perhatikan skala trafik studio sebelum meniru langsung." if ccu_val > 50000 else "Mainkan 10 menit di HP. Catat apa yang ditawarkan toko dalam 3 menit pertama dan aksi inti yang diulang.",
                       "label": L_CALC, "uid": uid})
    mom = ctx.get("momentum")
    if mom:
        moves = sorted(((g, v) for g, v in mom.items() if abs(v) >= 0.03), key=lambda kv: -abs(kv[1]))[:1]
        for g, v in moves:
            alerts.append({"level": "tren", "title": f"{g}: porsi Top Earning {'naik' if v > 0 else 'turun'} {abs(v) * 100:.1f} poin".replace(".", ","),
                           "detail": "Rata-rata 7 hari terakhir dibanding 7 hari sebelumnya (Indonesia, HP standar).",
                           "action": "Periksa game mana yang masuk atau keluar di tab Pembanding sebelum mengubah rencana.",
                           "label": L_CALC})
    for ch in ctx.get("price_changes", [])[:1]:
        nm = (games.get(str(ch["uid"])) or {}).get("name", ch["uid"])
        if ch["type"] == "harga":
            title = f"{nm} mengubah harga '{ch['name']}': {ch['old']} → {ch['new']} R$"
        else:
            title = f"{nm} menambah produk '{ch['name']}' ({ch['new']} R$)"
        alerts.append({"level": "harga", "title": title, "detail": "Perbandingan dua katalog harian terakhir (harga dasar global).",
                       "action": "Pertimbangkan apakah produk serupa layak masuk toko awal Anda.", "label": L_FACT, "uid": ch["uid"]})
    for row in ctx.get("overindex", [])[:1]:
        g = games.get(str(row["uid"])) or {}
        alerts.append({"level": "lokal", "title": f"{g.get('name')}: peringkat {row['id_rank']} di Indonesia, tidak masuk 200 besar global",
                       "detail": f"{g.get('l1') or '?'}. Menunjukkan selera khas pemain Indonesia.",
                       "action": "Pelajari tema dan setting-nya sebagai bahan tema lokal untuk kategori pilihan.",
                       "label": L_CALC, "uid": row["uid"]})
    return alerts[:5]


def overindex(snap, device, top=100):
    """Peringkat Indonesia vs global. None bila salah satu chart tidak terkumpul."""
    id_rank = metrics.te_ranks(snap, f"id|{device}", top)
    all_rank = metrics.te_ranks(snap, f"all|{device}", 200)
    if not id_rank or not all_rank:
        return None
    rows = []
    for uid, r in sorted(id_rank.items(), key=lambda kv: kv[1]):
        rows.append({"uid": uid, "id_rank": r, "all_rank": all_rank.get(uid)})
    return rows


def concept_verdicts(concepts, scores_key, order1, confidence_level="Rendah"):
    out = []
    order2_all = scoring.ranking(scores_key["2"])
    for c in concepts["concepts"]:
        s2 = scores_key["2"].get(c["l2"])
        s1 = scores_key["1"].get(c["l1"])
        rank = order1.index(c["l1"]) + 1 if c["l1"] in order1 else None
        subs_l1 = [g for g in order2_all if g.startswith(c["l1"] + metrics.SEP)]
        sub_rank = subs_l1.index(c["l2"]) + 1 if c["l2"] in subs_l1 else None
        comb2 = None if s2 is None else s2["combined"][scoring.DEFAULT_SET]
        comb2_txt = f"{comb2:.1f}".replace(".", ",") if comb2 is not None else "–"
        if s1 is None:
            verdict, why = "Tunda", f"{c['l1']} punya kurang dari {scoring.MIN_N[1]} game di Top Earning 1–100 Indonesia (HP standar)."
        elif s2 is None:
            verdict, why = "Tunda", f"Genre induk {c['l1']} peringkat #{rank}, tetapi sub-genre {c['l2'].split(metrics.SEP)[-1]} punya kurang dari {scoring.MIN_N[2]} game di Top Earning 1–100."
        elif confidence_level == "Rendah":
            verdict = "Pantau (data awal)"
            why = (f"Keyakinan dashboard masih Rendah. {c['l1']} peringkat #{rank}/{len(order1)}; "
                   f"sub-genre #{sub_rank}/{len(subs_l1)} (skor gabungan {comb2_txt}).")
        elif rank == 1 and sub_rank == 1:
            verdict, why = "Lanjut", f"Genre induk #1 dan sub-genre #1 (skor gabungan {comb2_txt})."
        elif rank <= 3 and (sub_rank == 1 or (comb2 is not None and comb2 >= 50)):
            verdict, why = "Opsi kuat", f"Genre induk #{rank}; sub-genre #{sub_rank}/{len(subs_l1)} (skor gabungan {comb2_txt})."
        else:
            verdict, why = "Tunda", f"Genre induk #{rank}/{len(order1)}; sub-genre #{sub_rank}/{len(subs_l1)} (skor gabungan {comb2_txt})."
        out.append({
            "id": c["id"], "name": c["name"], "l1": c["l1"], "l2": c["l2"], "why_map": c["why"], "rank": rank,
            "sub_rank": sub_rank,
            "combined": None if s1 is None else s1["combined"][scoring.DEFAULT_SET],
            "combined_l2": comb2,
            "verdict": verdict, "reason": why, "label": L_EST,
        })
    return out


def build(snap, rollups_all, today_hours, catalogs, rubric, concepts, freshness, now):
    complete = [r for r in rollups_all if r and r.get("hours")]
    use_rollups = len(complete) >= 3
    eval_rollups = complete[-scoring.GATES["eval_days"]:]
    eval_days = [parse_date(r["date"]) for r in eval_rollups] if use_rollups else [wib_date(now)]
    use_momentum = len(complete) >= 14

    categories = {str(level): {key: evaluation_genres(snap, eval_rollups, key, level, use_rollups) for key in all_keys()}
                  for level in (1, 2)}
    scores = all_scores(categories, complete, rubric, use_momentum)
    sd = {lvl: scores[lvl][DEFAULT_KEY] for lvl in ("1", "2")}
    order1 = scoring.ranking(sd["1"])
    pick1 = order1[0] if order1 else None
    subs = {g: v for g, v in sd["2"].items()
            if pick1 and g.startswith(pick1 + metrics.SEP) and not g.endswith(metrics.NO_SUBGENRE)}
    order2 = scoring.ranking(subs) if subs else []
    pick2 = order2[0] if order2 else None
    sens = scoring.sensitivity(sd["1"])
    sens2 = scoring.sensitivity(subs) if subs else None

    comps = {str(level): {key: comparables(snap, level, key) for key in all_keys()} for level in (1, 2)}
    summaries = catalog_summaries(catalogs[0] if catalogs else None)
    bps = blueprints(comps, summaries)
    target_genre, target_level = (pick2, "2") if pick2 else (pick1, "1")
    bp = ((bps.get(target_level) or {}).get(DEFAULT_KEY) or {}).get(target_genre) if target_genre else None
    if bp is None and pick1:
        bp = ((bps.get("1") or {}).get(DEFAULT_KEY) or {}).get(pick1)
    comp_uids = (comps[target_level][DEFAULT_KEY].get(target_genre) or []) if target_genre else []
    games = snap.get("games") or {}

    decision = None
    if pick1:
        cat1 = categories["1"][DEFAULT_KEY][pick1]
        sc1 = sd["1"][pick1]
        target_cat = categories[target_level][DEFAULT_KEY][target_genre]
        target_sc = subs[pick2] if pick2 else sc1
        parent_note = f"bagian dari genre induk {pick1}: {pct(cat1.get('te_wshare'))} bobot pasar" if pick2 else None
        mvp = (rubric["mvp"].get(pick2) if pick2 else None) or rubric["mvp"].get(pick1) or rubric["mvp"]["default"]
        shop = shop_recommendation(bp)
        top3 = comp_uids[:3]
        names = ", ".join((games.get(str(u)) or {}).get("name", str(u)).strip() for u in top3)
        actions = [
            {"text": f"Mainkan 3 pembanding teratas di HP: {names}. Catat apakah mekaniknya benar-benar sesuai sub-genre atau hanya menumpang tag, aksi inti 60 detik pertama, dan produk toko dalam 3 menit pertama.",
             "label": L_EST, "uids": top3},
            {"text": f"Bangun prototipe satu loop dengan aset Creator Store: {mvp['loop']} Target: bisa dimainkan 5 menit tanpa penjelasan.",
             "label": L_EST},
        ]
        if shop:
            items = "; ".join(f"{s['label']} ±{s['suggested']} R$" for s in shop[:3])
            actions.append({"text": f"Siapkan toko awal 3 produk mengikuti pembanding: {items}. Tampilkan harga lewat GetProductInfoAsync, bukan angka tetap.",
                            "label": L_EST, "basis": "Median harga antar-game pembanding setelah menyaring item dummy/iklan (HITUNGAN dari harga FAKTA, harga dasar global)."})
        else:
            actions.append({"text": "Katalog harga pembanding belum terkumpul. Tunggu run harian berikutnya sebelum menetapkan harga.",
                            "label": L_EST})
        decision = {
            "key": DEFAULT_KEY,
            "level1": {"genre": pick1, "combined": sc1["combined"][scoring.DEFAULT_SET], "opp": sc1["opp"][scoring.DEFAULT_SET], "fit": sc1["fit"]},
            "level2": ({"genre": pick2, "combined": subs[pick2]["combined"][scoring.DEFAULT_SET],
                        "opp": subs[pick2]["opp"][scoring.DEFAULT_SET], "fit": subs[pick2]["fit"],
                        "te_n100": categories["2"][DEFAULT_KEY][pick2]["te_n100"]} if pick2 else None),
            "ranking": [{"genre": g, "combined": sd["1"][g]["combined"][scoring.DEFAULT_SET], "opp": sd["1"][g]["opp"][scoring.DEFAULT_SET],
                         "fit": sd["1"][g]["fit"]} for g in order1],
            "sub_ranking": [{"genre": g, "combined": subs[g]["combined"][scoring.DEFAULT_SET], "opp": subs[g]["opp"][scoring.DEFAULT_SET],
                             "fit": subs[g]["fit"], "te_n100": categories["2"][DEFAULT_KEY][g]["te_n100"]} for g in order2],
            "reasons": reasons(target_cat, target_sc, DEFAULT_KEY, target_genre,
                               len(metrics.chart_items(snap, DEFAULT_KEY, "top-earning")), target_sc["fit_detail"], rubric,
                               level=int(target_level), parent_summary=parent_note),
            "actions": actions,
            "sensitivity": sens,
            "sensitivity_l2": sens2,
            "basis": {"type": "rollup" if use_rollups else "snapshot", "days": [d.isoformat() for d in eval_days],
                      "note": (f"Rata-rata tertimbang jam {len(eval_days)} hari terakhir." if use_rollups else
                               "Berdasarkan satu snapshot terbaru. Rata-rata harian dipakai setelah ada ≥3 hari data.")},
        }
        sizes = [(games.get(str(u)) or {}).get("max") for u in comp_uids]
        upd = [days_between(now, parse_iso((games.get(str(u)) or {}).get("updated"))) for u in comp_uids]
        decision["plan"] = {
            "mvp": mvp,
            "shop": shop,
            "blueprint": bp,
            "comparables": comp_uids[:8],
            "server_size": _med(sizes),
            "update_days": rnd(_med(upd), 1),
            "runner_up": order1[1] if len(order1) > 1 else None,
            "runner_up_l2": order2[1] if len(order2) > 1 else None,
        }

    conf = confidence(snap, rollups_all, today_hours, sd, pick1, order1, rubric, eval_days, sens,
                      pick2=pick2, order2=order2, sens2=sens2) if pick1 else None
    if decision:
        decision["confidence"] = conf
    mom = scoring.momentum_from_rollups(complete, DEFAULT_KEY, 1) if use_momentum else None
    cat_new = catalogs[0] if catalogs else None
    cat_old = catalogs[1] if len(catalogs) > 1 else None
    changes = price_changes(cat_new, cat_old, comp_uids)
    over = [r for r in (overindex(snap, "high_end_phone") or []) if r["all_rank"] is None]
    over_young = [r for r in over if (days_between(now, parse_iso((games.get(str(r["uid"])) or {}).get("created"))) or 9999) <= 180]
    alerts = build_alerts({"now": now, "freshness": freshness, "snap": snap, "momentum": mom,
                           "price_changes": changes, "overindex": over_young or over})
    conf_lvl = conf["level"] if conf else "Rendah"
    verdicts = concept_verdicts(concepts, sd, order1, confidence_level=conf_lvl) if pick1 else []
    return {
        "categories": categories,
        "scores": scores,
        "decision": decision,
        "alerts": alerts,
        "comparables": comps,
        "blueprints": bps,
        "summaries": summaries,
        "price_changes": changes,
        "overindex": {d: overindex(snap, d) or [] for d in ("high_end_phone", "low_end_phone")},
        "overindex_ok": {d: overindex(snap, d) is not None for d in ("high_end_phone", "low_end_phone")},
        "l2_coverage": {k: l2_coverage(snap, k) for k in all_keys()},
        "concepts": verdicts,
        "basis": {"use_rollups": use_rollups, "days": [d.isoformat() for d in eval_days], "momentum_from_rollups": use_momentum},
    }


def class_labels():
    return CLASS_LABELS


def seasonal_calendar():
    fixed = [{"start": s, "end": e, "label": lab, "tag": L_EST} for s, e, lab in SEASONAL]
    dated = [{"start": s, "end": e, "label": lab, "tag": L_EST} for s, e, lab in SEASONAL_DATES]
    return fixed + dated


def wib_today_hours(data_dir_hours, now, first_hour):
    """(jam terkumpul, jam seharusnya) untuk tanggal WIB hari ini sampai saat ini."""
    from .util import wib_day_utc_hours
    day = wib_date(now)
    hours = [h for h in wib_day_utc_hours(day) if h <= now and (first_hour is None or h >= first_hour)]
    got = sum(1 for h in hours if h.strftime("%Y-%m-%dT%H") in data_dir_hours)
    return got, len(hours)

