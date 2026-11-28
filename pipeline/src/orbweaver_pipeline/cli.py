"""CLI entrypoint for OrbWeaver P4 EO/GIS offline pipeline."""

from __future__ import annotations

import argparse
import json
from pathlib import Path

from orbweaver_pipeline import TULCEA_AOI_BBOX
from orbweaver_pipeline.copernicus_dem import build_tulcea_hillshade
from orbweaver_pipeline.manifest_helper import summarize_geo_artifacts, verify_geo_size_budget
from orbweaver_pipeline.osm_objectives import build_osm_objectives

REPO_ROOT = Path(__file__).resolve().parents[3]
RAW_DIR = REPO_ROOT / "data" / "raw"
GEO_DIR = REPO_ROOT / "data" / "processed" / "geo"


def _cmd_hillshade(args: argparse.Namespace) -> None:
    meta = build_tulcea_hillshade(
        GEO_DIR / "tulcea_hillshade.png",
        GEO_DIR / "tulcea_hillshade.bounds.json",
        raw_dir=RAW_DIR / "copernicus_dem",
        bbox=TULCEA_AOI_BBOX,
        width=args.width,
    )
    print(
        f"Generated tulcea_hillshade.png ({meta['width']}x{meta['height']}, "
        f"elev={meta['elevation_stats_m']}, nodata={meta['nodata_pixel_count']})"
    )


def _cmd_objectives(args: argparse.Namespace) -> None:
    gj = build_osm_objectives(
        GEO_DIR / "objectives.geojson",
        bbox=TULCEA_AOI_BBOX,
        cache_path=RAW_DIR / "osm" / "tulcea_objectives_raw.json",
        use_cache=not args.no_cache,
    )
    props = gj["properties"]
    print(
        f"Generated objectives.geojson ({props['feature_count']} features, "
        f"counts={props['counts_by_kind']})"
    )


def _cmd_report(_: argparse.Namespace) -> None:
    total_bytes, oversized = verify_geo_size_budget(GEO_DIR)
    report = {
        "geo_dir": str(GEO_DIR.relative_to(REPO_ROOT)),
        "total_bytes": total_bytes,
        "oversized": oversized,
        "artifacts": summarize_geo_artifacts(GEO_DIR),
    }
    print(json.dumps(report, indent=2))


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="orbweaver-pipeline",
        description="OrbWeaver P4 EO / GIS offline artifact generator",
    )
    sub = parser.add_subparsers(dest="command", required=True)

    p_hill = sub.add_parser("hillshade", help="Build Copernicus DEM GLO-30 hillshade + bounds")
    p_hill.add_argument("--width", type=int, default=1400, help="Output PNG width in pixels")
    p_hill.set_defaults(func=_cmd_hillshade)

    p_obj = sub.add_parser("objectives", help="Build OSM civil objectives GeoJSON")
    p_obj.add_argument("--no-cache", action="store_true", help="Ignore cached raw Overpass JSON")
    p_obj.set_defaults(func=_cmd_objectives)

    p_g1 = sub.add_parser("gate1", help="Run all Gate 1 P4 generators (hillshade + objectives)")
    p_g1.add_argument("--width", type=int, default=1400, help="Output PNG width in pixels")
    p_g1.add_argument("--no-cache", action="store_true", help="Ignore cached raw Overpass JSON")

    def _run_gate1(args: argparse.Namespace) -> None:
        _cmd_hillshade(args)
        _cmd_objectives(args)
        _cmd_report(args)

    p_g1.set_defaults(func=_run_gate1)

    p_rep = sub.add_parser("report", help="Print SHA-256 and size budget report for P1 manifest")
    p_rep.set_defaults(func=_cmd_report)

    ns = parser.parse_args(argv)
    ns.func(ns)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
