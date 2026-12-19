import unittest

from robloxintel.net import HttpError
from robloxintel.sources import fetch_catalog, fetch_chart, fetch_games, parse_jisdor
from robloxintel.util import parse_iso

from .helpers import FakeClient, fixture_text


class ChartTest(unittest.TestCase):
    def test_two_pages_keep_official_order(self):
        client = FakeClient([("pageToken=", fixture_text("chart_top_earning_id_p2.json")),
                             ("get-sort-content", fixture_text("chart_top_earning_id.json"))])
        chart, responses = fetch_chart(client, "top-earning", "id", "high_end_phone", pages=2)
        self.assertEqual(len(responses), 2)
        self.assertEqual([i["uid"] for i in chart["items"]][:3], [6701277882, 10563114921, 994732206])
        self.assertEqual(chart["applied"], "device=high_end_phone,age=all,country=id")
        self.assertIn("sorted by total robux spent in the last 7 days", chart["info"])
        self.assertEqual(chart["items"][0]["l1"], "Simulation")
        self.assertIn("country=id", responses[0].url)
        self.assertIn("pageToken=", responses[1].url)

    def test_keeps_first_page_when_second_fails(self):
        class Flaky(FakeClient):
            def get(self, url, headers=None):
                if "pageToken=" in url:
                    raise HttpError("HTTP 429 untuk " + url, status=429, url=url)
                return super().get(url, headers)

        client = Flaky([("get-sort-content", fixture_text("chart_top_earning_id.json"))])
        chart, responses = fetch_chart(client, "top-earning", "all", "high_end_phone", pages=2)
        self.assertEqual(len(chart["items"]), 3)
        self.assertIn("halaman 2 gagal", chart["partial"])
        self.assertEqual(len(responses), 1)

    def test_stops_without_next_token(self):
        client = FakeClient([("get-sort-content", fixture_text("chart_top_earning_id_p2.json"))])
        chart, responses = fetch_chart(client, "top-earning", "id", "high_end_phone", pages=3)
        self.assertEqual(len(responses), 1)
        self.assertEqual(len(chart["items"]), 2)


class GamesTest(unittest.TestCase):
    def test_normalizes_details(self):
        client = FakeClient([("games.roblox.com", fixture_text("games.json"))])
        details, _ = fetch_games(client, [7326934954, 10563114921])
        g = details[7326934954]
        self.assertEqual(g["l1"], "Survival")
        self.assertEqual(g["max"], 25)
        self.assertEqual(g["creator"], "Grandma's Favourite Games")
        self.assertEqual(details[10563114921]["l2"], "Tycoon")
        self.assertIsNotNone(parse_iso(g["created"]))

    def test_batches_of_50(self):
        client = FakeClient([("games.roblox.com", '{"data":[]}')])
        fetch_games(client, list(range(1, 121)))
        self.assertEqual(len(client.seen), 3)
        self.assertEqual(client.seen[0].split("universeIds=")[1].count(",") + 1, 50)


class CatalogTest(unittest.TestCase):
    def test_paginates_passes_and_reads_products(self):
        client = FakeClient([("pageToken=id_2pk", fixture_text("passes_p2.json")),
                             ("game-passes", fixture_text("passes_p1.json")),
                             ("developerproducts", fixture_text("products.json"))])
        entry, responses = fetch_catalog(client, 994732206, 5, 10)
        self.assertEqual(len(entry["passes"]), 3)
        self.assertEqual(entry["passes"][0], [6738811, "Fruit Notifier", 2700, True])
        self.assertEqual(entry["passes"][2][2], None)
        self.assertEqual(len(entry["products"]), 3)
        self.assertEqual(entry["products"][0][2], 70)
        self.assertFalse(entry["passes_truncated"])
        self.assertFalse(entry["products_truncated"])
        self.assertEqual(len(responses), 3)

    def test_flags_truncated_catalog_when_pages_exhausted(self):
        client = FakeClient([
            ("game-passes", '{"gamePasses":[{"id":1,"displayName":"A","price":10,"isForSale":true}],"nextPageToken":"more_p"}'),
            ("developerproducts", '{"developerProducts":[{"ProductId":2,"displayName":"B","PriceInRobux":20,"IsForSale":true}],"nextPageCursor":"more_c"}'),
        ])
        entry, _ = fetch_catalog(client, 101, pass_pages=1, product_pages=1)
        self.assertTrue(entry["passes_truncated"])
        self.assertTrue(entry["products_truncated"])


class JisdorTest(unittest.TestCase):
    def test_parses_latest_row(self):
        parsed = parse_jisdor(fixture_text("jisdor.html"))
        self.assertEqual(parsed["date"], "2026-12-18")
        self.assertAlmostEqual(parsed["idr_per_usd"], 18423.0)

    def test_returns_none_on_unknown_layout(self):
        self.assertIsNone(parse_jisdor("<html>tidak ada tabel</html>"))


if __name__ == "__main__":
    unittest.main()
