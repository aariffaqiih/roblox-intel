import math
import unittest
from datetime import datetime, timedelta, timezone

from robloxintel import metrics
from robloxintel.util import iso, parse_iso, wib_day_utc_hours

AT = datetime(2026, 12, 19, 9, 7, tzinfo=timezone.utc)


def tiny_snapshot():
    games = {
        "1": {"l1": "Simulation", "l2": "Incremental Simulator", "creator_id": 1, "max": 8,
              "created": iso(AT - timedelta(days=30)), "updated": iso(AT - timedelta(days=2))},
        "2": {"l1": "Survival", "l2": "", "creator_id": 2, "max": 12,
              "created": iso(AT - timedelta(days=500)), "updated": iso(AT - timedelta(days=10))},
        "3": {"l1": "Simulation", "l2": "Tycoon", "creator_id": 3, "max": 6,
              "created": iso(AT - timedelta(days=400)), "updated": iso(AT - timedelta(days=4))},
        "4": {"l1": "RPG", "l2": "", "creator_id": 4, "max": 20,
              "created": iso(AT - timedelta(days=900)), "updated": iso(AT - timedelta(days=1))},
    }
    key = "id|high_end_phone"
    return {
        "at": iso(AT),
        "games": games,
        "charts": {
            f"{key}|top-earning": {"items": [[1, 100, 90, 10], [2, 300, 80, 20], [3, 50, 1, 1], [4, 200, 0, 0]]},
            f"{key}|top-revisited": {"items": [[2, 0, 0, 0], [4, 0, 0, 0]]},
            f"{key}|top-trending": {"items": [[1, 0, 0, 0]]},
            f"{key}|up-and-coming": {"items": [[1, 0, 0, 0], [3, 0, 0, 0]]},
        },
    }


class ComputeTest(unittest.TestCase):
    def setUp(self):
        self.m = metrics.compute(tiny_snapshot(), "id|high_end_phone", 1)
        self.g = self.m["genres"]

    def test_weighted_share(self):
        total = 1 + 1 / math.log2(3) + 0.5 + 1 / math.log2(5)
        self.assertAlmostEqual(self.g["Simulation"]["te_wshare"], round(1.5 / total, 4))
        self.assertEqual(self.g["Simulation"]["te_n50"], 2)
        self.assertAlmostEqual(self.g["Simulation"]["te_share50"], 0.5)
        self.assertEqual(self.g["Simulation"]["best_rank"], 1)

    def test_rank_gap_uses_player_rank(self):
        # Peringkat pemain: 2 (300) =1, 4 (200) =2, 1 (100) =3, 3 (50) =4.
        self.assertEqual(self.g["Simulation"]["eff_gap"], 1.5)
        self.assertEqual(self.g["Survival"]["eff_gap"], -1)
        self.assertEqual(self.g["RPG"]["eff_gap"], -2)

    def test_newcomers_and_smoothing(self):
        self.assertEqual(self.g["Simulation"]["new90_n"], 1)
        self.assertEqual(self.g["Simulation"]["new180_n"], 1)
        self.assertAlmostEqual(self.g["Simulation"]["new_share_s"], 0.5)

    def test_revisited_and_trending(self):
        self.assertEqual(self.g["Survival"]["rev_n"], 1)
        self.assertAlmostEqual(self.g["Survival"]["rev_share"], 0.5)
        self.assertEqual(self.g["Simulation"]["trend_n"], 2)
        self.assertEqual(self.m["n_trend"], 2)

    def test_concentration_and_likes(self):
        self.assertAlmostEqual(self.g["Simulation"]["top3_conc"], 1.0)
        self.assertAlmostEqual(self.g["Simulation"]["like_med"], round((0.9 + 0.5) / 2, 4))
        self.assertIsNone(self.g["RPG"]["like_med"])

    def test_subgenre_level(self):
        sub = metrics.compute(tiny_snapshot(), "id|high_end_phone", 2)["genres"]
        self.assertIn("Simulation › Incremental Simulator", sub)
        self.assertIn("Survival › (tanpa sub-genre)", sub)

    def test_average_zero_fills_counts(self):
        m1 = metrics.compute(tiny_snapshot(), "id|high_end_phone", 1)
        avg = metrics.average([m1, {"genres": {}}])
        self.assertAlmostEqual(avg["genres"]["Simulation"]["te_n50"], 1.0)
        self.assertEqual(avg["genres"]["Simulation"]["best_rank"], 1)
        self.assertEqual(avg["genres"]["Simulation"]["hours_present"], 1)

    def test_excludes_sponsored_and_computes_hhi_norm(self):
        snap = tiny_snapshot()
        # Mark game #1 (Simulation) as sponsored
        snap["charts"]["id|high_end_phone|top-earning"]["items"][0].append(True)
        res = metrics.compute(snap, "id|high_end_phone", 1)
        self.assertEqual(res["sponsored_excluded"], 1)
        self.assertEqual(res["n_te"], 3)
        self.assertEqual(res["genres"]["Simulation"]["te_n100"], 1)
        self.assertEqual(res["genres"]["Simulation"]["hhi_norm"], 1.0)
        self.assertNotIn(1, metrics.te_ranks(snap, "id|high_end_phone"))


class TimeTest(unittest.TestCase):
    def test_parse_iso_variants(self):
        self.assertEqual(parse_iso("2025-03-04T04:46:49.73Z").microsecond, 730000)
        self.assertEqual(parse_iso("2026-12-16T00:26:46.207Z").minute, 26)
        self.assertIsNone(parse_iso("bukan tanggal"))

    def test_wib_day_starts_at_17_utc(self):
        hours = wib_day_utc_hours(datetime(2026, 12, 19).date())
        self.assertEqual(len(hours), 24)
        self.assertEqual(iso(hours[0]), "2026-12-18T17:00:00Z")
        self.assertEqual(iso(hours[-1]), "2026-12-19T16:00:00Z")


if __name__ == "__main__":
    unittest.main()
