import json
import tempfile
import time
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path

from robloxintel import collect, rollup, site_build, store
from robloxintel.util import hour_bucket, iso, read_json, wib_date

from .helpers import FakeClient, make_catalog, make_snapshot

T0 = datetime(2026, 12, 17, 17, 7, tzinfo=timezone.utc)  # 18 Des 2026 00:07 WIB


class TierTest(unittest.TestCase):
    def test_hourly_once_per_bucket(self):
        now = datetime(2026, 12, 19, 9, 2, tzinfo=timezone.utc)
        self.assertTrue(collect.plan_tiers({}, now)["hourly"])
        idx = {"last_hourly": hour_bucket(now), "last_catalog": wib_date(now).isoformat()}
        self.assertFalse(collect.plan_tiers(idx, now + timedelta(minutes=50))["hourly"])
        self.assertTrue(collect.plan_tiers(idx, now + timedelta(minutes=60))["hourly"])
        self.assertFalse(collect.plan_tiers(idx, now)["daily"])
        self.assertTrue(collect.plan_tiers(idx, now, force="daily")["daily"])

    def test_daily_follows_wib_date(self):
        idx = {"last_hourly": "x", "last_catalog": "2026-12-19"}
        self.assertFalse(collect.plan_tiers(idx, datetime(2026, 12, 19, 16, 59, tzinfo=timezone.utc))["daily"])
        self.assertTrue(collect.plan_tiers(idx, datetime(2026, 12, 19, 17, 1, tzinfo=timezone.utc))["daily"])


class LiveTest(unittest.TestCase):
    def test_append_pads_and_trims(self):
        live = None
        for i in range(5):
            tracked = [1, 2] if i < 3 else [2, 3]
            playing = {1: 10 + i, 2: 20 + i, 3: 30 + i}
            live = collect.append_live(live, f"t{i}", playing, {1: "A", 2: "B", 3: "A"}, tracked, window=4)
        self.assertEqual(live["t"], ["t1", "t2", "t3", "t4"])
        self.assertEqual(live["g"]["1"], [11, 12, None, None])
        self.assertEqual(live["g"]["3"], [None, None, 33, 34])
        self.assertEqual(live["cat"]["A"], [11, 12, 33, 34])
        for arr in list(live["g"].values()) + list(live["cat"].values()):
            self.assertEqual(len(arr), 4)

    def test_tracked_ids_unique(self):
        ids = collect.tracked_ids(make_snapshot(T0))
        self.assertEqual(len(ids), len(set(ids)))


class CatalogQueueTest(unittest.TestCase):
    def client(self):
        return FakeClient([("game-passes", '{"gamePasses":[{"id":1,"displayName":"VIP","price":199,"isForSale":true}],"nextPageToken":""}'),
                           ("developerproducts", '{"developerProducts":[],"nextPageCursor":null}')])

    def test_deadline_leaves_queue_for_next_run(self):
        fetched, _, errors, remaining = collect.collect_catalog_batch(self.client(), [1, 2, 3], time.monotonic() - 1)
        self.assertEqual(fetched, {})
        self.assertEqual(remaining, [1, 2, 3])
        self.assertEqual(errors, [])

    def test_advance_merges_and_drains(self):
        with tempfile.TemporaryDirectory() as tmp:
            data = Path(tmp)
            store.save_catalog(data, datetime(2026, 12, 18).date(), make_catalog("2026-12-18"))
            index = {"catalog_queue": [101, 999], "catalog_day": "2026-12-19", "catalog_targets": 2}
            report = {"errors": [], "saved": {}}
            collect.advance_catalog(self.client(), data, index, time.monotonic() + 60, report)
            self.assertEqual(index["catalog_queue"], [])
            self.assertIn("catalog_checked_at", index)
            self.assertTrue(report["saved"]["catalog_progress"])
            latest = store.latest_catalogs(data, 1)[0]
            self.assertEqual(latest["date"], "2026-12-19")
            self.assertEqual(latest["games"]["101"]["passes"], [[1, "VIP", 199, True]])
            self.assertIn("105", latest["games"])  # dibawa dari katalog sebelumnya
            self.assertIn("999", latest["games"])


class PipelineTest(unittest.TestCase):
    def test_hourly_save_rollup_and_site(self):
        with tempfile.TemporaryDirectory() as tmp:
            data, state, site = Path(tmp) / "data", Path(tmp) / "state", Path(tmp) / "site"
            # 30 jam data mulai 18 Des 00:07 WIB, dengan satu jam hilang.
            for i in range(30):
                if i == 5:
                    continue
                snap = make_snapshot(T0 + timedelta(hours=i))
                self.assertTrue(store.save_hourly(data, snap))
                self.assertFalse(store.save_hourly(data, snap))
            store.save_catalog(data, datetime(2026, 12, 18).date(), make_catalog("2026-12-18"))
            index = {"first_hour": hour_bucket(T0), "last_hourly": hour_bucket(T0 + timedelta(hours=29)),
                     "last_live": iso(T0 + timedelta(hours=29)), "fx": make_catalog("2026-12-18")["fx"]}
            store.save_index(data, index)
            now = T0 + timedelta(hours=29, minutes=3)
            days = rollup.days_to_close(index, set(store.list_rollups(data)), now)
            self.assertEqual([d.isoformat() for d in days], ["2026-12-18"])
            r = rollup.build(days[0], rollup.snaps_for_day(data, days[0]), T0, now)
            self.assertEqual(r["hours"], 23)
            self.assertEqual(r["expected"], 24)
            store.save_rollup(data, r)
            self.assertEqual(store.list_rollups(data), ["2026-12-18"])

            latest = site_build.build(data, state, site, "owner/repo", now=now)
            self.assertEqual(latest["status"], "ok")
            for name in ("latest.json", "live.json", "history.json", "catalog.json", "health.json", "summary.json"):
                self.assertTrue((site / "data" / name).exists(), name)
            self.assertTrue((site / "index.html").exists())
            d = latest["decision"]
            self.assertIsNotNone(d)
            self.assertEqual(d["level1"]["genre"], "Simulation")
            self.assertTrue(d["level2"]["genre"].startswith("Simulation › "))
            self.assertEqual(len(d["reasons"]), 3)
            self.assertEqual(len(d["actions"]), 3)
            for item in d["reasons"] + d["actions"]:
                self.assertIn(item["label"], ("FAKTA", "HITUNGAN", "BUKAN FAKTA"))
            self.assertEqual(d["confidence"]["level"], "Rendah")
            self.assertLessEqual(len(latest["alerts"]), 5)
            self.assertTrue(d["plan"]["shop"])
            verdicts = {c["id"]: c["verdict"] for c in latest["concepts"]}
            self.assertEqual(set(verdicts), {"piket", "reset", "suwuk", "northstar"})
            self.assertGreater(latest["quality"]["completeness"]["expected"], 0)
            json.dumps(read_json(site / "data" / "latest.json"))

    def test_site_without_data(self):
        with tempfile.TemporaryDirectory() as tmp:
            latest = site_build.build(Path(tmp) / "data", Path(tmp) / "state", Path(tmp) / "site", "owner/repo")
            self.assertEqual(latest["status"], "menunggu_data")
            self.assertTrue((Path(tmp) / "site" / "data" / "latest.json").exists())


if __name__ == "__main__":
    unittest.main()
