"""OpenStreetMap civil objectives pipeline (Tulcea corridor AOI, Romania).

Fetches real OSM civil objectives (schools, hospitals/clinics, town halls, ports/ferry
terminals, and civil-defense siren masts) via Overpass API, normalizes them to the
frozen OrbWeaver `ObjectiveKind` enum, deduplicates overlapping OSM primitives, and
emits an offline-ready GeoJSON file under `data/processed/geo/objectives.geojson`.

Provenance: strictly `OBSERVED` (real OSM ODbL 1.0 records; never fabricated).
"""

from __future__ import annotations

import json
import math
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
from collections import Counter
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from orbweaver_pipeline import TULCEA_AOI_BBOX
from orbweaver_pipeline.manifest_helper import MAX_SINGLE_GEO_FILE_BYTES

VALID_OBJECTIVE_KINDS = frozenset(
    {"SCHOOL", "HOSPITAL", "TOWN_HALL", "PORT", "SIREN_MAST", "OTHER"}
)

OVERPASS_ENDPOINTS = (
    "https://overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
    "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
)

USER_AGENT = "OrbWeaver-CASSINI-Hackathon/0.1 (P4 GIS Pipeline; Romania Civil Resilience)"

ELEMENT_TYPE_PRIORITY = {"relation": 3, "way": 2, "node": 1}

FALLBACK_NAMES_RO = {
    "SCHOOL": "Unitate de învățământ (OSM fără nume)",
    "HOSPITAL": "Unitate sanitară (OSM fără nume)",
    "TOWN_HALL": "Primărie (OSM fără nume)",
    "PORT": "Punct portuar / bac (OSM fără nume)",
    "SIREN_MAST": "Sirenă protecție civilă (OSM fără nume)",
    "OTHER": "Obiectiv civil (OSM fără nume)",
}

KEPT_OSM_TAG_KEYS = (
    "amenity",
    "emergency",
    "harbour",
    "industrial",
    "landuse",
    "location",
    "man_made",
    "operator",
    "seamark:type",
    "siren:type",
)


def build_overpass_query(
    bbox: tuple[float, float, float, float] = TULCEA_AOI_BBOX,
    *,
    country_iso: str = "RO",
    timeout_s: int = 60,
) -> str:
    """Build an Overpass QL query for civil objectives inside Romania and `bbox`."""
    west, south, east, north = bbox
    bbox_str = f"{south:.4f},{west:.4f},{north:.4f},{east:.4f}"
    return (
        f"[out:json][timeout:{timeout_s}];\n"
        f'area["ISO3166-1"="{country_iso}"][admin_level=2]->.ro;\n'
        "(\n"
        f'  nwr["amenity"="school"](area.ro)({bbox_str});\n'
        f'  nwr["amenity"="hospital"](area.ro)({bbox_str});\n'
        f'  nwr["amenity"="clinic"](area.ro)({bbox_str});\n'
        f'  nwr["amenity"="townhall"](area.ro)({bbox_str});\n'
        f'  nwr["industrial"="port"](area.ro)({bbox_str});\n'
        f'  nwr["landuse"="port"](area.ro)({bbox_str});\n'
        f'  nwr["harbour"](area.ro)({bbox_str});\n'
        f'  nwr["seamark:type"="harbour"](area.ro)({bbox_str});\n'
        f'  nwr["amenity"="ferry_terminal"](area.ro)({bbox_str});\n'
        f'  nwr["emergency"="siren"](area.ro)({bbox_str});\n'
        f'  nwr["man_made"="siren"](area.ro)({bbox_str});\n'
        ");\n"
        "out center tags;\n"
    )


def fetch_overpass_elements(
    query: str,
    *,
    cache_path: Path | None = None,
    use_cache: bool = True,
    endpoints: tuple[str, ...] = OVERPASS_ENDPOINTS,
    timeout_s: int = 70,
    retries_per_endpoint: int = 2,
) -> tuple[dict[str, Any], str]:
    """Fetch Overpass JSON with mirror failover and optional local raw cache."""
    if use_cache and cache_path is not None and cache_path.exists():
        raw = json.loads(cache_path.read_text(encoding="utf-8"))
        return raw, "local_cache"

    encoded = urllib.parse.urlencode({"data": query}).encode("utf-8")
    errors: list[str] = []

    for endpoint in endpoints:
        for attempt in range(retries_per_endpoint):
            req = urllib.request.Request(
                endpoint,
                data=encoded,
                headers={"User-Agent": USER_AGENT, "Accept": "application/json"},
            )
            try:
                with urllib.request.urlopen(req, timeout=timeout_s) as resp:
                    payload_bytes = resp.read()
                parsed = json.loads(payload_bytes.decode("utf-8"))
                if "elements" not in parsed:
                    raise ValueError(f"Overpass response from {endpoint} missing 'elements'")
                if cache_path is not None:
                    cache_path.parent.mkdir(parents=True, exist_ok=True)
                    cache_path.write_bytes(payload_bytes)
                return parsed, endpoint
            except (urllib.error.URLError, TimeoutError, ValueError, json.JSONDecodeError) as exc:
                errors.append(f"{endpoint} (attempt {attempt + 1}): {exc}")
                if attempt + 1 < retries_per_endpoint:
                    time.sleep(2 ** (attempt + 1))

    raise RuntimeError("All Overpass API endpoints failed: " + "; ".join(errors))


def classify_osm_tags(tags: dict[str, str]) -> str | None:
    """Map raw OSM tags strictly to OrbWeaver `ObjectiveKind` enum."""
    amenity = tags.get("amenity", "").strip().lower()
    emergency = tags.get("emergency", "").strip().lower()
    man_made = tags.get("man_made", "").strip().lower()
    industrial = tags.get("industrial", "").strip().lower()
    landuse = tags.get("landuse", "").strip().lower()
    seamark = tags.get("seamark:type", "").strip().lower()

    if emergency == "siren" or man_made == "siren":
        return "SIREN_MAST"
    if amenity in ("hospital", "clinic"):
        return "HOSPITAL"
    if amenity == "school":
        return "SCHOOL"
    if amenity == "townhall":
        return "TOWN_HALL"
    if (
        industrial == "port"
        or landuse == "port"
        or "harbour" in tags
        or seamark == "harbour"
        or amenity == "ferry_terminal"
    ):
        return "PORT"
    return None


def _normalize_name(name: str | None) -> str:
    if not name:
        return ""
    decomposed = unicodedata.normalize("NFKD", name.lower().strip())
    ascii_only = "".join(ch for ch in decomposed if not unicodedata.combining(ch))
    return " ".join(ascii_only.split())


def haversine_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Great-circle distance in meters between two WGS84 points."""
    r_earth = 6_371_000.0
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlam = math.radians(lon2 - lon1)
    a = math.sin(dphi / 2.0) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(dlam / 2.0) ** 2
    return 2.0 * r_earth * math.atan2(math.sqrt(a), math.sqrt(max(0.0, 1.0 - a)))


def _extract_coordinates(element: dict[str, Any]) -> tuple[float, float] | None:
    if "lat" in element and "lon" in element:
        return float(element["lon"]), float(element["lat"])
    center = element.get("center")
    if isinstance(center, dict) and "lat" in center and "lon" in center:
        return float(center["lon"]), float(center["lat"])
    return None


def _is_within_bbox(
    lon: float, lat: float, bbox: tuple[float, float, float, float]
) -> bool:
    west, south, east, north = bbox
    return west <= lon <= east and south <= lat <= north


def _is_duplicate_candidate(existing: dict[str, Any], candidate: dict[str, Any]) -> bool:
    """Return True if two same-kind OSM features likely represent the exact same facility."""
    if existing["properties"]["kind"] != candidate["properties"]["kind"]:
        return False
    lon1, lat1 = existing["geometry"]["coordinates"]
    lon2, lat2 = candidate["geometry"]["coordinates"]
    dist_m = haversine_m(lat1, lon1, lat2, lon2)
    if dist_m > 75.0:
        return False

    name1 = _normalize_name(existing["properties"].get("osm_name"))
    name2 = _normalize_name(candidate["properties"].get("osm_name"))
    if not name1 or not name2:
        # Unnamed node/way co-located within 40 m of another same-kind feature
        return dist_m <= 40.0
    if name1 == name2 or name1 in name2 or name2 in name1:
        return True
    # Common Romanian hospital/townhall duplicate: "Spitalul Macin" vs "Spitalul Orasenesc Macin"
    tokens1 = set(name1.split())
    tokens2 = set(name2.split())
    overlap = tokens1 & tokens2
    return len(overlap) >= 2 and dist_m <= 60.0


def elements_to_features(
    elements: list[dict[str, Any]],
    *,
    bbox: tuple[float, float, float, float] = TULCEA_AOI_BBOX,
) -> list[dict[str, Any]]:
    """Convert Overpass elements into deduplicated, contract-aligned GeoJSON features."""
    raw_features: list[tuple[tuple[int, int, str], dict[str, Any]]] = []
    seen_ids: set[str] = set()

    for elem in elements:
        elem_type = elem.get("type")
        elem_id = elem.get("id")
        if elem_type not in ELEMENT_TYPE_PRIORITY or elem_id is None:
            continue
        osm_id = f"{elem_type}/{elem_id}"
        if osm_id in seen_ids:
            continue
        seen_ids.add(osm_id)

        tags = elem.get("tags") or {}
        kind = classify_osm_tags(tags)
        if kind is None or kind not in VALID_OBJECTIVE_KINDS:
            continue

        coords = _extract_coordinates(elem)
        if coords is None:
            continue
        lon, lat = coords
        if not _is_within_bbox(lon, lat, bbox):
            continue

        raw_name = tags.get("name")
        if isinstance(raw_name, str):
            raw_name = raw_name.strip() or None
        else:
            raw_name = None

        # Skip obvious OSM mapper test/duplicate marker if co-located
        if raw_name and "duplikát" in raw_name.lower():
            continue

        display_name = raw_name if raw_name is not None else FALLBACK_NAMES_RO[kind]
        locality = (
            tags.get("addr:city")
            or tags.get("addr:town")
            or tags.get("addr:village")
            or tags.get("is_in:city")
            or None
        )
        kept_tags = {k: str(tags[k]) for k in KEPT_OSM_TAG_KEYS if k in tags}

        feature: dict[str, Any] = {
            "type": "Feature",
            "properties": {
                "osm_id": osm_id,
                "name": display_name,
                "osm_name": raw_name,
                "name_in_osm": raw_name is not None,
                "kind": kind,
                "locality": locality,
                "osm_tags": kept_tags,
                "provenance": "OBSERVED",
                "license": "ODbL 1.0",
                "attribution": "OSM © contributors",
            },
            "geometry": {
                "type": "Point",
                "coordinates": [round(lon, 6), round(lat, 6)],
            },
        }
        # Rank higher-fidelity primitives first so deduplication keeps relation > way > node
        # and named > unnamed
        rank = (
            1 if raw_name is not None else 0,
            ELEMENT_TYPE_PRIORITY[elem_type],
            osm_id,
        )
        raw_features.append((rank, feature))

    # Sort descending by quality rank for deduplication
    raw_features.sort(key=lambda item: (item[0][0], item[0][1]), reverse=True)

    deduped: list[dict[str, Any]] = []
    for _, candidate in raw_features:
        if any(_is_duplicate_candidate(existing, candidate) for existing in deduped):
            continue
        deduped.append(candidate)

    # Deterministic final ordering: by kind, then osm_id
    deduped.sort(key=lambda f: (f["properties"]["kind"], f["properties"]["osm_id"]))
    return deduped


def build_osm_objectives(
    output_path: Path,
    *,
    bbox: tuple[float, float, float, float] = TULCEA_AOI_BBOX,
    cache_path: Path | None = None,
    use_cache: bool = True,
) -> dict[str, Any]:
    """Fetch, normalize, and write `data/processed/geo/objectives.geojson`."""
    query = build_overpass_query(bbox)
    raw_payload, _ = fetch_overpass_elements(
        query, cache_path=cache_path, use_cache=use_cache
    )
    elements = raw_payload.get("elements", [])
    features = elements_to_features(elements, bbox=bbox)

    counts = Counter(f["properties"]["kind"] for f in features)
    osm_snapshot_ts = (
        raw_payload.get("osm3s", {}).get("timestamp_osm_base")
        or datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")
    )
    generated_ts = datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")

    siren_count = counts.get("SIREN_MAST", 0)
    coverage_note = (
        f"Acoperirea OSM pentru sirenele de protecție civilă (emergency=siren) în județul Tulcea "
        f"este redusă ({siren_count} obiectiv cartografiat în AOI); lipsa din OSM reflectă "
        "cartografiere incompletă, nu absența fizică pe teren."
    )

    west, south, east, north = bbox
    geojson: dict[str, Any] = {
        "type": "FeatureCollection",
        "name": "orbweaver_tulcea_objectives",
        "bbox": [west, south, east, north],
        "properties": {
            "provenance": "OBSERVED",
            "native_resolution": "Vector OSM (schools, hospitals, town halls, ports, siren masts)",
            "country_filter": "ISO3166-1=RO",
            "bbox": [west, south, east, north],
            "osm_snapshot_ts": osm_snapshot_ts,
            "generated_ts": generated_ts,
            "raw_element_count": len(elements),
            "feature_count": len(features),
            "counts_by_kind": {
                kind: counts.get(kind, 0)
                for kind in ("SCHOOL", "HOSPITAL", "TOWN_HALL", "PORT", "SIREN_MAST")
            },
            "osm_coverage_note": coverage_note,
            "source": "OpenStreetMap (Overpass API)",
            "license": "ODbL 1.0",
            "attribution": "OSM © contributors",
        },
        "features": features,
    }

    output_path.parent.mkdir(parents=True, exist_ok=True)
    serialized = json.dumps(geojson, ensure_ascii=False, indent=2) + "\n"
    raw_bytes = serialized.encode("utf-8")
    if len(raw_bytes) > MAX_SINGLE_GEO_FILE_BYTES:
        raise ValueError(
            f"objectives.geojson exceeds 2 MB budget ({len(raw_bytes)} bytes)"
        )
    output_path.write_bytes(raw_bytes)
    return geojson
