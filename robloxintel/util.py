"""Utilitas waktu dan berkas."""

import gzip
import io
import json
import re
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

from .config import WIB

_ISO = re.compile(
    r"^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?(Z|[+-]\d{2}:?\d{2})?$"
)


def parse_iso(value):
    """Parse ISO 8601 dari API Roblox (pecahan detik 1-7 digit, akhiran Z) ke UTC."""
    if not value or not isinstance(value, str):
        return None
    m = _ISO.match(value.strip())
    if not m:
        return None
    y, mo, d, h, mi, se, frac, tz = m.groups()
    micro = int((frac or "0")[:6].ljust(6, "0"))
    dt = datetime(int(y), int(mo), int(d), int(h), int(mi), int(se or 0), micro)
    if tz in (None, "Z"):
        offset = timedelta(0)
    else:
        sign = 1 if tz[0] == "+" else -1
        digits = tz[1:].replace(":", "")
        offset = sign * timedelta(hours=int(digits[:2]), minutes=int(digits[2:4] or 0))
    return dt.replace(tzinfo=timezone(offset)).astimezone(timezone.utc)


def iso(dt):
    return dt.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def utcnow():
    return datetime.now(timezone.utc).replace(microsecond=0)


def hour_bucket(dt):
    return dt.astimezone(timezone.utc).strftime("%Y-%m-%dT%H")


def wib_date(dt):
    return dt.astimezone(WIB).date()


def wib_day_utc_hours(day):
    """24 awal jam (UTC) yang membentuk satu tanggal WIB."""
    start = datetime(day.year, day.month, day.day, tzinfo=WIB).astimezone(timezone.utc)
    return [start + timedelta(hours=i) for i in range(24)]


def parse_date(value):
    return date.fromisoformat(value)


def days_between(later, earlier):
    if later is None or earlier is None:
        return None
    return (later - earlier).total_seconds() / 86400.0


def write_json(path, obj, compact=False):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    if compact:
        text = json.dumps(obj, ensure_ascii=False, separators=(",", ":"))
    else:
        text = json.dumps(obj, ensure_ascii=False, indent=2)
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(text, encoding="utf-8")
    tmp.replace(path)


def read_json(path, default=None):
    path = Path(path)
    if not path.exists():
        return default
    return json.loads(path.read_text(encoding="utf-8"))


def write_json_gz(path, obj):
    """Gzip deterministik (mtime=0) supaya isi yang sama menghasilkan byte yang sama."""
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    raw = json.dumps(obj, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    buf = io.BytesIO()
    with gzip.GzipFile(filename="", mode="wb", fileobj=buf, mtime=0, compresslevel=9) as gz:
        gz.write(raw)
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_bytes(buf.getvalue())
    tmp.replace(path)


def read_json_gz(path, default=None):
    path = Path(path)
    if not path.exists():
        return default
    with gzip.open(path, "rb") as f:
        return json.loads(f.read().decode("utf-8"))


def rnd(value, digits=4):
    if value is None:
        return None
    return round(value, digits)
