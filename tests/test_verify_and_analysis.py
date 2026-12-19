import json
import unittest
from datetime import datetime, timedelta, timezone

from robloxintel import analysis, scoring, verify
from robloxintel.config import FACTS_DIR
from robloxintel.util import wib_date

from .helpers import FakeClient, fixture_text, make_snapshot

T0 = datetime(2026, 12, 1, 17, 7, tzinfo=timezone.utc)


class VerifyTest(unittest.TestCase):
    def test_parse_jisdor_gate(self):
        good = FakeClient([("bi.go.id", fixture_text("jisdor.html"))])
        r_ok = verify.check_one(good, "https://www.bi.go.id/jisdor", ["JISDOR"], parse_jisdor=True)
        self.assertEqual(r_ok["status"], "ok")

        bad = FakeClient([("bi.go.id", "<html><body>JISDOR tabel berubah</body></html>")])
        r_bad = verify.check_one(bad, "https://www.bi.go.id/jisdor", ["JISDOR"], parse_jisdor=True)
        self.assertEqual(r_bad["status"], "gagal")
        self.assertTrue(any("parse_jisdor" in m for m in r_bad["missing"]))


class AnalysisIntegrityTest(unittest.TestCase):
    def test_l2_coverage_and_sponsored_alert_filter(self):
        snap = make_snapshot(T0)
        snap["games"]["102"]["l2"] = ""
        snap["games"]["109"]["l2"] = ""
        cov = analysis.l2_coverage(snap, "id|high_end_phone")
        self.assertEqual(cov["Survival"]["total"], 3)
        self.assertEqual(cov["Survival"]["missing"], 2)
        self.assertAlmostEqual(cov["Survival"]["ratio"], round(2 / 3, 4))

        # Mark game 101 (age 30d) as sponsored -> excluded from young alerts
        snap["charts"]["id|high_end_phone|top-earning"]["items"][0].append(True)
        alerts = analysis.build_alerts({"now": T0, "freshness": {}, "snap": snap, "momentum": None, "price_changes": [], "overindex": []})
        self.assertFalse(any(a.get("uid") == 101 for a in alerts))

    def test_bootstrap_gap_supports_momentum(self):
        from robloxintel import rollup

        rubric = json.loads((FACTS_DIR / "team_fit.json").read_text(encoding="utf-8"))
        days = []
        for i in range(14):
            dt = T0 + timedelta(days=i)
            snap = make_snapshot(dt)
            days.append(rollup.build(wib_date(dt), [snap], T0, dt))
        res = scoring.bootstrap_gap(
            days, "id|high_end_phone", 1, rubric,
            lambda s: scoring.mean_genres(s, "all|high_end_phone", 1),
            "Simulation", "Survival", n=20, seed=7, use_momentum=True,
            eff_ref_fn=lambda s: scoring.mean_genres(s, "all|high_end_phone", 1),
        )
        self.assertIsNotNone(res)
        self.assertEqual(res["days"], 14)

    def test_seasonal_ramadan_and_aligned_l2_reasons_and_verdicts(self):
        from datetime import date
        from robloxintel import rollup

        self.assertIsNotNone(analysis.is_seasonal(date(2026, 3, 20)))
        self.assertIsNone(analysis.is_seasonal(date(2026, 4, 15)))

        rubric = json.loads((FACTS_DIR / "team_fit.json").read_text(encoding="utf-8"))
        concepts = json.loads((FACTS_DIR / "concepts.json").read_text(encoding="utf-8"))
        snap = make_snapshot(T0)
        res = analysis.build(snap, [], (1, 1), [], rubric, concepts, {}, T0)
        d = res["decision"]
        # Hero target is L2 (Simulation › Incremental Simulator) and reasons must cite its L2 fit, not L1 65
        self.assertTrue(d["level2"]["genre"].startswith("Simulation › "))
        self.assertIn(d["level2"]["genre"], d["reasons"][0]["text"])
        self.assertIn("73,8/100", d["reasons"][2]["text"])
        # While confidence is Rendah, concept verdicts should not claim "Opsi kuat"
        for v in res["concepts"]:
            self.assertNotEqual(v["verdict"], "Opsi kuat")
            self.assertIn("sub_rank", v)

        # Confirm sponsored items are excluded from overindex
        snap["charts"]["id|high_end_phone|top-earning"]["items"][0].append(True)
        ov = analysis.overindex(snap, "high_end_phone")
        self.assertFalse(any(r["uid"] == 101 for r in ov))


if __name__ == "__main__":
    unittest.main()
