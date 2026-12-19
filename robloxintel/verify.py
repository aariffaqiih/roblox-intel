"""Pemeriksa sumber: memastikan link fakta masih hidup dan kutipannya masih ada."""

import io
import re
from pathlib import Path

from . import sources
from .config import FACTS_DIR
from .net import Client, HttpError
from .util import iso, read_json, utcnow, write_json

_TAGS = re.compile(r"<[^>]+>")
_SPACE = re.compile(r"\s+")
BLOCKED_STATUS = {401, 403, 429}


def _normalize(text):
    text = _TAGS.sub(" ", text)
    for a, b in (("&nbsp;", " "), ("&amp;", "&"), ("&#39;", "'"), ("&quot;", '"'), ("\u2019", "'"), ("\u00a0", " ")):
        text = text.replace(a, b)
    return _SPACE.sub(" ", text).lower()


def _pdf_text(body):
    try:
        from pypdf import PdfReader  # opsional; dipasang di workflow verify
    except ImportError:
        return None
    reader = PdfReader(io.BytesIO(body))
    return "\n".join((page.extract_text() or "") for page in reader.pages)


def check_one(client, url, contains, pdf=False, parse_jisdor=False):
    try:
        resp = client.get(url, headers={"Accept": "*/*"})
    except HttpError as exc:
        if exc.status in BLOCKED_STATUS:
            # Situs menolak server otomatis (proteksi bot). Ini bukan bukti faktanya berubah.
            return {"status": "tidak_dicek", "http": exc.status,
                    "detail": f"situs menolak pemeriksa otomatis (HTTP {exc.status}); cek manual lewat link"}
        return {"status": "gagal", "http": exc.status, "detail": str(exc)}
    is_pdf = pdf or resp.headers.get("content-type", "").lower().startswith("application/pdf") or resp.body[:4] == b"%PDF"
    if is_pdf:
        text = _pdf_text(resp.body)
        if text is None:
            return {"status": "tidak_dicek", "http": resp.status, "detail": "pypdf tidak terpasang"}
    else:
        text = resp.text()
    hay = _normalize(text)
    missing = [c for c in contains if _normalize(c) not in hay]
    if parse_jisdor and sources.parse_jisdor(text) is None:
        missing.append("parse_jisdor() gagal membaca tabel kurs BI")
    return {
        "status": "ok" if not missing else "gagal",
        "http": resp.status,
        "missing": missing,
        "sha256": resp.sha256,
    }


def run(data_dir):
    client = Client(min_interval=0.5)
    official = read_json(Path(FACTS_DIR) / "official.json", {"facts": []})
    estimates = read_json(Path(FACTS_DIR) / "estimates.json", {"estimates": []})
    results = {}
    for f in official["facts"]:
        check = f.get("check") or {}
        r = check_one(
            client,
            f["url"],
            check.get("contains") or [],
            bool(check.get("pdf")),
            bool(check.get("parse_jisdor")),
        )
        r["checked_at"] = iso(utcnow())
        results[f["id"]] = r
    for e in estimates["estimates"]:
        r = check_one(client, e["url"], [])
        r["checked_at"] = iso(utcnow())
        r["note"] = "Hanya memeriksa link hidup. Angka estimasi tidak bisa diverifikasi."
        results[e["id"]] = r
    out = {"schema": 1, "checked_at": iso(utcnow()), "results": results}
    write_json(Path(data_dir) / "facts_status.json", out)
    failed = [k for k, v in results.items() if v["status"] == "gagal"]
    return out, failed
