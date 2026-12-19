"""CLI: python -m robloxintel <perintah>

  run          Kumpulkan data sesuai jadwal (live / per jam / harian) lalu bangun situs.
  build-site   Bangun ulang situs dari data yang sudah ada.
  verify-facts Periksa link dan kutipan fakta resmi.
  fetch-chart  Tampilkan satu chart beserta link sumbernya.
  probe        Uji perilaku endpoint dan tulis docs/temuan-endpoint.md.
  commit-needed  Cetak true/false: apakah run terakhir menyimpan data baru.
"""

import argparse
import json
import sys
from pathlib import Path

from .config import DEFAULT_REPO, DOCS_DIR
from .util import read_json


def _print_err(msg):
    print(msg, file=sys.stderr)


def cmd_run(args):
    from . import collect, site_build

    report = collect.run(
        args.data,
        args.state,
        args.out,
        repo=args.repo,
        force=args.force,
        skip_live=args.no_live,
        tier_mode=args.tier,
    )
    site_build.build(args.data, args.state, args.site, args.repo)
    print(json.dumps({"tiers": report["tiers"], "saved": report["saved"], "errors": report["errors"][:5],
                      "http": report["http"]}, ensure_ascii=False))
    return 0


def cmd_build_site(args):
    from . import site_build

    latest = site_build.build(args.data, args.state, args.site, args.repo)
    d = latest.get("decision") or {}
    print(json.dumps({"status": latest.get("status"), "pick": (d.get("level1") or {}).get("genre"),
                      "sub": (d.get("level2") or {}).get("genre")}, ensure_ascii=False))
    return 0


def cmd_verify(args):
    from . import verify

    out, failed = verify.run(args.data)
    for fid, r in out["results"].items():
        print(f"{r['status']:12} {fid} {r.get('missing') or ''}")
    if failed:
        _print_err(f"{len(failed)} sumber gagal diverifikasi: {', '.join(failed)}")
        return 1 if args.strict else 0
    return 0


def cmd_fetch_chart(args):
    from .net import Client
    from .sources import fetch_chart

    chart, responses = fetch_chart(Client(), args.sort, args.country, args.device, args.pages)
    print(f"{chart['display']} | {chart['applied']}")
    print(f"Definisi: {chart['info']}")
    for r in responses:
        print(f"Sumber [FAKTA]: {r.url}\n  diambil {r.fetched_at} UTC, sha256 {r.sha256[:16]}…")
    for i, it in enumerate(chart["items"][: args.limit], 1):
        print(f"{i:>3}. {it['name'][:48]:48} {it['l1'][:22]:22} pemain global {it['ccu']}")
    return 0


def cmd_commit_needed(args):
    report = read_json(Path(args.state) / "last_run.json", {}) or {}
    saved = report.get("saved") or {}
    need = bool(
        saved.get("hourly")
        or saved.get("catalog")
        or saved.get("rollups")
        or saved.get("catalog_progress")
        or saved.get("state_backup")
        or saved.get("index")
    )
    print("true" if need else "false")
    return 0


def cmd_probe(args):
    from .net import Client, HttpError
    from .sources import chart_url, games_url, fetch_chart
    from .util import iso, utcnow

    client = Client()
    lines = [f"# Temuan endpoint (otomatis, {iso(utcnow())})", ""]

    def try_get(url, headers=None):
        try:
            r = client.get(url, headers=headers)
            return r.status, r
        except HttpError as exc:
            return exc.status, None

    for n in (50, 51, 100):
        ids = list(range(1, n)) + [7326934954]
        status, _ = try_get(games_url(ids))
        lines.append(f"- games.roblox.com/v1/games dengan {n} ID: HTTP {status}")
    for country in ("id", "ph", "my", "th", "vn", "all"):
        chart, _ = fetch_chart(client, "top-earning", country, "high_end_phone", 1)
        lines.append(f"- Top Earning country={country}: appliedFilters = `{chart['applied']}`, {len(chart['items'])} game di halaman 1")
    status, r = try_get(chart_url("top-earning", "id", "high_end_phone"), headers={"Origin": "https://example.github.io"})
    acao = (r.headers.get("access-control-allow-origin") if r else None) or "(tidak ada)"
    lines.append(f"- CORS explore-api: Access-Control-Allow-Origin = {acao}")
    status, r = try_get(games_url([7326934954]), headers={"Origin": "https://example.github.io"})
    acao = (r.headers.get("access-control-allow-origin") if r else None) or "(tidak ada)"
    lines.append(f"- CORS games API: Access-Control-Allow-Origin = {acao}")
    lines.append("")
    lines.append("Kesimpulan: bila CORS tidak mengizinkan origin GitHub Pages, browser tidak bisa memanggil API Roblox langsung. Dashboard membaca JSON hasil kolektor.")
    path = Path(DOCS_DIR) / "temuan-endpoint.md"
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print("\n".join(lines))
    return 0


def main(argv=None):
    p = argparse.ArgumentParser(prog="robloxintel")
    sub = p.add_subparsers(dest="cmd", required=True)

    def common(sp):
        sp.add_argument("--data", default="data", help="folder branch data")
        sp.add_argument("--state", default="state", help="folder state (cache)")
        sp.add_argument("--site", default="_site", help="folder keluaran situs")
        sp.add_argument("--repo", default=DEFAULT_REPO)

    sp = sub.add_parser("run")
    common(sp)
    sp.add_argument("--out", default="out", help="folder arsip mentah untuk Release")
    sp.add_argument("--force", choices=["hourly", "daily", "all"], default=None)
    sp.add_argument("--tier", choices=["auto", "live", "hourly", "daily"], default="auto")
    sp.add_argument("--no-live", action="store_true")
    sp.set_defaults(func=cmd_run)

    sp = sub.add_parser("build-site")
    common(sp)
    sp.set_defaults(func=cmd_build_site)

    sp = sub.add_parser("verify-facts")
    sp.add_argument("--data", default="data")
    sp.add_argument("--strict", action="store_true")
    sp.set_defaults(func=cmd_verify)

    sp = sub.add_parser("fetch-chart")
    sp.add_argument("--sort", default="top-earning")
    sp.add_argument("--country", default="id")
    sp.add_argument("--device", default="high_end_phone")
    sp.add_argument("--pages", type=int, default=1)
    sp.add_argument("--limit", type=int, default=20)
    sp.set_defaults(func=cmd_fetch_chart)

    sp = sub.add_parser("commit-needed")
    sp.add_argument("--state", default="state")
    sp.set_defaults(func=cmd_commit_needed)

    sp = sub.add_parser("probe")
    sp.set_defaults(func=cmd_probe)

    args = p.parse_args(argv)
    return args.func(args)


if __name__ == "__main__":
    sys.exit(main())
