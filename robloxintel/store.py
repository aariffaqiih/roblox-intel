"""Tata letak penyimpanan di branch `data`.

data/
  index.json                            status ringkas (ditulis ulang tiap jam, kecil)
  hourly/YYYY/MM/DD/HH.json.gz          snapshot ringkas per jam UTC (ditulis sekali)
  rollup/YYYY-MM/YYYY-MM-DD.json        rata-rata harian per tanggal WIB (ditulis sekali)
  catalog/YYYY-MM/YYYY-MM-DD.json.gz    katalog harga harian (hanya bila berubah)
  facts_status.json                     hasil pemeriksaan sumber mingguan

Subfolder per bulan dipakai supaya workflow cukup mengambil bulan-bulan terakhir
(sparse checkout), sehingga waktu clone tidak tumbuh terus.
"""

import os
from datetime import datetime, timezone
from pathlib import Path

from .util import parse_iso, read_json, read_json_gz, write_json, write_json_gz


def hourly_path(data_dir, hour_dt):
    h = hour_dt.astimezone(timezone.utc)
    return Path(data_dir) / "hourly" / f"{h:%Y}" / f"{h:%m}" / f"{h:%d}" / f"{h:%H}.json.gz"


def save_hourly(data_dir, snap):
    """Simpan snapshot. Mengembalikan False bila jam itu sudah tersimpan (tidak menimpa)."""
    hour_dt = parse_iso(snap["hour"] + ":00:00Z")
    path = hourly_path(data_dir, hour_dt)
    if path.exists():
        return False
    write_json_gz(path, snap)
    return True


def load_hourly(data_dir, hour_dt):
    return read_json_gz(hourly_path(data_dir, hour_dt))


def list_hourly_files(data_dir):
    root = Path(data_dir) / "hourly"
    if not root.exists():
        return []
    return sorted(root.glob("*/*/*/*.json.gz"))


def latest_hourly(data_dir):
    files = list_hourly_files(data_dir)
    return read_json_gz(files[-1]) if files else None


def hour_from_path(path):
    p = Path(path)
    day, month, year = p.parent.name, p.parent.parent.name, p.parent.parent.parent.name
    hour = p.name.split(".")[0]
    return datetime(int(year), int(month), int(day), int(hour), tzinfo=timezone.utc)


def rollup_path(data_dir, day_iso):
    return Path(data_dir) / "rollup" / day_iso[:7] / f"{day_iso}.json"


def list_rollups(data_dir):
    root = Path(data_dir) / "rollup"
    if not root.exists():
        return []
    return sorted(p.stem for p in root.glob("*/*.json"))


def load_rollup(data_dir, day_iso):
    return read_json(rollup_path(data_dir, day_iso))


def save_rollup(data_dir, rollup):
    write_json(rollup_path(data_dir, rollup["date"]), rollup, compact=True)


def catalog_files(data_dir):
    root = Path(data_dir) / "catalog"
    if not root.exists():
        return []
    return sorted(root.glob("*/*.json.gz"))


def latest_catalogs(data_dir, n=2):
    files = catalog_files(data_dir)[-n:]
    return [read_json_gz(f) for f in reversed(files)]


def save_catalog(data_dir, day, catalog):
    iso_day = day.isoformat()
    write_json_gz(Path(data_dir) / "catalog" / iso_day[:7] / f"{iso_day}.json.gz", catalog)


def load_index(data_dir):
    return read_json(Path(data_dir) / "index.json", {}) or {}


def save_index(data_dir, index):
    write_json(Path(data_dir) / "index.json", index)


def dir_size(path):
    total = 0
    for root, dirs, files in os.walk(path):
        dirs[:] = [d for d in dirs if d != ".git"]
        for f in files:
            try:
                total += os.path.getsize(os.path.join(root, f))
            except OSError:
                pass
    return total
