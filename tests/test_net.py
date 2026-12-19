import gzip
import json
import unittest

from robloxintel.net import decode_body


class DecodeBodyTest(unittest.TestCase):
    def setUp(self):
        self.plain = json.dumps({"topicLayoutData": {"infoText": "sorted by total robux spent in the last 7 days"}}).encode()
        self.packed = gzip.compress(self.plain)

    def test_header_any_case(self):
        self.assertEqual(decode_body(self.packed, "gzip"), self.plain)
        self.assertEqual(decode_body(self.packed, "GZIP"), self.plain)

    def test_magic_bytes_without_header(self):
        # Kasus run pertama di GitHub Actions: header huruf kecil tidak terbaca, isi tetap gzip.
        self.assertEqual(decode_body(self.packed, ""), self.plain)

    def test_plain_untouched(self):
        self.assertEqual(decode_body(self.plain, ""), self.plain)


if __name__ == "__main__":
    unittest.main()
