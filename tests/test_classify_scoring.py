import json
import unittest

from robloxintel import scoring
from robloxintel.classify import blueprint, classify, is_gift, nearest_price_point, summarize_catalog
from robloxintel.config import FACTS_DIR


class ClassifyTest(unittest.TestCase):
    def test_real_product_names(self):
        cases = {
            "Self Revive": "revive", "Revive Everyone": "revive", "Gift 20 Diamonds": "mata_uang",
            "20 Diamonds": "mata_uang", "Skip to Level 2": "lewati", "Reroll Classes (1)": "gacha",
            "2x Boss Drops": "boost", "Starter Survival Kit": "bundel", "Starter Pack": "bundel",
            "Fruit Notifier": "item", "VIP": "vip", "Donate 10000": "donasi",
            "1,000 Doubloons": "mata_uang", "Gift to Friend": "lainnya",
            "Rifle (single life)": "item", "Decorator Pass": "lainnya",
        }
        for name, expected in cases.items():
            self.assertEqual(classify(name), expected, name)
        self.assertTrue(is_gift("Gift 20 Diamonds"))
        self.assertTrue(is_gift("[GIFT!] Flying Carpet"))
        self.assertTrue(is_gift("Gift to Friend"))
        self.assertFalse(is_gift("20 Diamonds"))

    def test_price_point(self):
        self.assertEqual(nearest_price_point(97), 99)
        self.assertEqual(nearest_price_point(150), 149)
        self.assertIsNone(nearest_price_point(None))

    def test_blueprint_shares_and_medians(self):
        a = summarize_catalog({"passes": [[1, "VIP", 199, True]], "products": [[2, "100 Coins", 49, True], [3, "Off", None, False]]})
        b = summarize_catalog({"passes": [[4, "VIP Pass", 249, True]], "products": [[5, "500 Gems", 79, True]]})
        bp = blueprint([a, b])
        by = {c["cls"]: c for c in bp["classes"]}
        self.assertEqual(bp["n_games"], 2)
        self.assertEqual(by["vip"]["games"], 2)
        self.assertEqual(by["vip"]["pass"]["median"], 224)
        self.assertEqual(by["mata_uang"]["product"]["median"], 64)
        self.assertEqual(a["n_product_sale"], 1)

    def test_filters_dummy_prices_and_uses_per_game_medians(self):
        g1 = summarize_catalog({
            "passes": [[1, "Gift 2x Coins", 50, True]],
            "products": [[i + 10, "2x Boost", 500, True] for i in range(10)]
            + [[90, "Ad Video Reward", 1000000000, True], [91, "2X Luck - Test", 90000, True], [92, "----", 50, True]],
        })
        g2 = summarize_catalog({"passes": [], "products": [[20, "2x Speed", 40, True]]})
        g3 = summarize_catalog({"passes": [], "products": [[30, "2x Speed", 60, True]]})
        self.assertEqual(g1["n_filtered_dummy"], 3)
        bp = blueprint([g1, g2, g3])
        by = {c["cls"]: c for c in bp["classes"]}
        self.assertEqual(bp["filtered_dummy"], 3)
        # Per-game medians for boost products are [500, 40, 60] -> median is 60 (not pooled 500)
        self.assertEqual(by["boost"]["product"]["median"], 60.0)
        self.assertEqual(by["boost"]["product"]["n"], 3)
        self.assertEqual(by["boost"]["gift_games"], 1)


class ScoringTest(unittest.TestCase):
    def setUp(self):
        self.rubric = json.loads((FACTS_DIR / "team_fit.json").read_text(encoding="utf-8"))

    def test_kendall(self):
        self.assertEqual(scoring.kendall_tau(["a", "b", "c"], ["a", "b", "c"]), 1.0)
        self.assertEqual(scoring.kendall_tau(["a", "b", "c"], ["c", "b", "a"]), -1.0)
        self.assertIsNone(scoring.kendall_tau(["a"], ["a"]))

    def test_minmax_constant_is_half(self):
        self.assertEqual(scoring._minmax({"a": 1, "b": 1}), {"a": 0.5, "b": 0.5})

    def test_team_fit_range_and_override(self):
        base = scoring.team_fit(self.rubric, "Simulation", 1)
        sub = scoring.team_fit(self.rubric, "Simulation › Incremental Simulator", 2)
        rpg = scoring.team_fit(self.rubric, "RPG", 1)
        unknown = scoring.team_fit(self.rubric, "Genre Baru", 1)
        for r in (base, sub, rpg, unknown):
            self.assertTrue(0 <= r["fit"] <= 100)
        self.assertGreater(sub["fit"], base["fit"])
        self.assertGreater(base["fit"], rpg["fit"])
        self.assertEqual(unknown["fit"], 50.0)

    def test_weights_sum_to_100(self):
        for ws in scoring.WEIGHT_SETS.values():
            self.assertEqual(sum(ws["w"].values()), 100)
            self.assertEqual(set(ws["w"]), {c for c, _ in scoring.COMPONENTS})

    def test_score_all_and_sensitivity(self):
        genres = {
            "Simulation": {"te_n100": 40, "te_wshare": 0.45, "eff_gap": 5, "new_share_s": 0.4, "top3_conc": 0.3, "rev_share": 0.3, "trend_share": 0.5},
            "RPG": {"te_n100": 10, "te_wshare": 0.15, "eff_gap": 8, "new_share_s": 0.1, "top3_conc": 0.7, "rev_share": 0.1, "trend_share": 0.05},
            "Survival": {"te_n100": 8, "te_wshare": 0.1, "eff_gap": -3, "new_share_s": 0.3, "top3_conc": 0.6, "rev_share": 0.2, "trend_share": 0.2},
            "Puzzle": {"te_n100": 1, "te_wshare": 0.01},
        }
        sc = scoring.score_all(genres, 1, self.rubric)
        self.assertNotIn("Puzzle", sc)
        order = scoring.ranking(sc)
        self.assertEqual(order[0], "Simulation")
        sens = scoring.sensitivity(sc)
        self.assertTrue(sens["pass"])
        self.assertEqual(sens["base"], "Simulation")

    def test_l2_excludes_no_subgenre_and_isolates_global_eff(self):
        genres = {
            "Simulation › Tycoon": {"te_n100": 10, "te_wshare": 0.4, "eff_gap": 2, "new_share_s": 0.3, "hhi_norm": 0.2, "rev_share": 0.2, "trend_share": 0.3},
            "Simulation › Idle": {"te_n100": 5, "te_wshare": 0.1, "eff_gap": 1, "new_share_s": 0.2, "hhi_norm": 0.3, "rev_share": 0.1, "trend_share": 0.1},
            "Simulation › (tanpa sub-genre)": {"te_n100": 8, "te_wshare": 0.2, "eff_gap": 50, "new_share_s": 0.9, "hhi_norm": 0.1, "rev_share": 0.5, "trend_share": 0.8},
        }
        eff_ref = {"Simulation › Tycoon": {"eff_gap": 10}, "Simulation › Idle": {"eff_gap": 2}}
        sc = scoring.score_all(genres, 2, self.rubric, local_ref=eff_ref, eff_ref=eff_ref)
        self.assertNotIn("Simulation › (tanpa sub-genre)", sc)
        # Tycoon gets full normalized eff_gap=1.0 from global eff_ref rather than clamped by (tanpa sub-genre)=50
        self.assertEqual(sc["Simulation › Tycoon"]["norm"]["efisiensi"], 1.0)
        self.assertEqual(sc["Simulation › Tycoon"]["norm"]["terbuka"], 1.0)

    def test_weekly_groups_requires_full_day_and_weighted_mean(self):
        rollups = []
        for i in range(7):
            day = f"2026-12-{14 + i:02d}"  # Mon..Sun
            rollups.append({
                "date": day, "hours": 24 if i > 0 else 2, "expected": 24,
                "completeness": 1.0 if i > 0 else 2 / 24, "full_day": i > 0,
                "metrics": {"1": {"id|high_end_phone": {"Simulation": {"te_wshare": 0.5 if i > 0 else 0.1}}}},
            })
        self.assertEqual(scoring.weekly_groups(rollups), [])
        # Hours-weighted mean puts ~0.495 instead of unweighted 0.443
        mg = scoring.mean_genres(rollups, "id|high_end_phone", 1)
        self.assertGreater(mg["Simulation"]["te_wshare"], 0.49)


if __name__ == "__main__":
    unittest.main()
