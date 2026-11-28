"""CLI entrypoint for OrbWeaver P4 EO/GIS offline pipeline."""

from __future__ import annotations

import argparse
import json
from pathlib import Path

from orbweaver_pipeline import TULCEA_AOI_BBOX
from orbweaver_pipeline.copernicus_dem import build_tulcea_hillshade
from orbweaver_pipeline.corine_landcover import build_landcover_masks
from orbweaver_pipeline.illustrative_layers import (
    build_corridor_geojson,
    build_drone_track_replay_geojson,
    build_nodes_illustrative_geojson,
)
from orbweaver_pipeline.los_screening import build_los_screen
from orbweaver_pipeline.manifest_helper import summarize_geo_artifacts, verify_geo_size_budget
from orbweaver_pipeline.osm_objectives import build_osm_objectives
from orbweaver_pipeline.regional_basemap import build_regional_basemap

REPO_ROOT = Path(__file__).resolve().parents[3]
RAW_DIR = REPO_ROOT / "data" / "raw"
GEO_DIR = REPO_ROOT / "data" / "processed" / "geo"
FIXTURES_DIR = REPO_ROOT / "contracts" / "fixtures"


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


def _cmd_landcover(_: argparse.Namespace) -> None:
    gj = build_landcover_masks(
        GEO_DIR / "landcover_masks.geojson",
        raw_dir=RAW_DIR / "clc2018",
        bbox=TULCEA_AOI_BBOX,
    )
    props = gj["properties"]
    print(
        f"Generated landcover_masks.geojson ({props['feature_count']} features, "
        f"counts={props['counts_by_class']}, valid_ratio={props['valid_coverage_ratio']}, "
        f"nodata_px={props['nodata_pixel_count']})"
    )


def _cmd_los(_: argparse.Namespace) -> None:
    gj = build_los_screen(
        GEO_DIR / "los_screen.geojson",
        raw_dir=RAW_DIR / "copernicus_dem",
        bbox=TULCEA_AOI_BBOX,
    )
    props = gj["properties"]
    print(
        f"Generated los_screen.geojson ({props['feature_count']} features, "
        f"visible_km2={props['visible_area_km2']}, "
        f"macin_babadag_shadow_pct={props['macin_babadag_shadow_fraction'] * 100:.1f}%)"
    )


def _cmd_illustrative(_: argparse.Namespace) -> None:
    corridor = build_corridor_geojson(GEO_DIR / "corridor.geojson")
    nodes = build_nodes_illustrative_geojson(
        FIXTURES_DIR / "nodes.json", GEO_DIR / "nodes_illustrative.geojson"
    )
    track = build_drone_track_replay_geojson(
        FIXTURES_DIR / "track.json", GEO_DIR / "drone_track_replay.geojson"
    )
    print(
        f"Generated corridor.geojson ({corridor['properties']['feature_count']} features), "
        f"nodes_illustrative.geojson ({nodes['properties']['feature_count']} nodes), "
        f"drone_track_replay.geojson ({track['properties']['feature_count']} features)"
    )


def _cmd_basemap(args: argparse.Namespace) -> None:
    out = build_regional_basemap(
        Path(args.ne_dir), GEO_DIR / "objectives.geojson", GEO_DIR / "regional_basemap.geojson"
    )
    print(
        f"Generated regional_basemap.geojson ({len(out['features'])} features; "
        f"rivers: {', '.join(out['properties']['river_names_ro'])})"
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

    p_lc = sub.add_parser("landcover", help="Build CORINE Land Cover 2018 masks GeoJSON")
    p_lc.set_defaults(func=_cmd_landcover)

    p_los = sub.add_parser("los", help="Build Copernicus DEM Măcin–Babadag LOS proxy GeoJSON")
    p_los.set_defaults(func=_cmd_los)

    p_ill = sub.add_parser(
        "illustrative", help="Build HYPOTHETICAL corridor, nodes, and drone track replay GeoJSONs"
    )
    p_ill.set_defaults(func=_cmd_illustrative)

    p_bm = sub.add_parser(
        "basemap",
        help="Build the offline regional zoom-out basemap from downloaded Natural Earth 1:10M",
    )
    p_bm.add_argument(
        "--ne-dir",
        required=True,
        help="Folder with ne_10m_{admin_0_countries,lakes,lakes_europe,"
        "rivers_lake_centerlines,populated_places_simple}.geojson (never committed)",
    )
    p_bm.set_defaults(func=_cmd_basemap)

    p_g1 = sub.add_parser("gate1", help="Run all Gate 1 P4 generators (hillshade + objectives)")
    p_g1.add_argument("--width", type=int, default=1400, help="Output PNG width in pixels")
    p_g1.add_argument("--no-cache", action="store_true", help="Ignore cached raw Overpass JSON")

    def _run_gate1(args: argparse.Namespace) -> None:
        _cmd_hillshade(args)
        _cmd_objectives(args)
        _cmd_report(args)

    p_g1.set_defaults(func=_run_gate1)

    p_g2 = sub.add_parser(
        "gate2", help="Run all Gate 2 P4 generators (landcover + los + illustrative layers)"
    )

    def _run_gate2(args: argparse.Namespace) -> None:
        _cmd_landcover(args)
        _cmd_los(args)
        _cmd_illustrative(args)
        _cmd_report(args)

    p_g2.set_defaults(func=_run_gate2)

    p_rep = sub.add_parser("report", help="Print SHA-256 and size budget report for P1 manifest")
    p_rep.set_defaults(func=_cmd_report)

    ns = parser.parse_args(argv)
    ns.func(ns)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
