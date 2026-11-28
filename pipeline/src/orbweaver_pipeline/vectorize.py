"""Pure-Python/NumPy raster-to-GeoJSON polygonizer and Douglas-Peucker simplifier.

Converts 2D boolean raster masks into RFC-7946 compliant GeoJSON Polygon geometries
without requiring external C geospatial libraries (GDAL/GEOS/shapely).
"""

from __future__ import annotations

import math
from collections import defaultdict
from collections.abc import Callable
from typing import Any


def _point_line_distance_sq(
    px: float, py: float, ax: float, ay: float, bx: float, by: float
) -> float:
    dx = bx - ax
    dy = by - ay
    denom = dx * dx + dy * dy
    if denom == 0.0:
        return (px - ax) ** 2 + (py - ay) ** 2
    t = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / denom))
    proj_x = ax + t * dx
    proj_y = ay + t * dy
    return (px - proj_x) ** 2 + (py - proj_y) ** 2


def douglas_peucker(
    points: list[tuple[float, float]], epsilon: float
) -> list[tuple[float, float]]:
    """Iterative Douglas-Peucker polyline simplification."""
    if len(points) <= 2 or epsilon <= 0.0:
        return list(points)

    eps_sq = epsilon * epsilon
    keep = [False] * len(points)
    keep[0] = True
    keep[-1] = True
    stack: list[tuple[int, int]] = [(0, len(points) - 1)]

    while stack:
        start, end = stack.pop()
        ax, ay = points[start]
        bx, by = points[end]
        max_dist_sq = -1.0
        max_idx = -1
        for i in range(start + 1, end):
            px, py = points[i]
            d_sq = _point_line_distance_sq(px, py, ax, ay, bx, by)
            if d_sq > max_dist_sq:
                max_dist_sq = d_sq
                max_idx = i
        if max_dist_sq > eps_sq and max_idx != -1:
            keep[max_idx] = True
            stack.append((start, max_idx))
            stack.append((max_idx, end))

    return [pt for pt, flag in zip(points, keep, strict=True) if flag]


def simplify_closed_ring(
    ring: list[tuple[float, float]], epsilon: float
) -> list[tuple[float, float]]:
    """Simplify a closed ring `[p0, ..., p0]` while guaranteeing >= 4 vertices."""
    if len(ring) <= 4:
        return ring
    open_pts = ring[:-1]
    p0 = open_pts[0]
    far_idx = max(
        range(1, len(open_pts)),
        key=lambda i: (open_pts[i][0] - p0[0]) ** 2 + (open_pts[i][1] - p0[1]) ** 2,
    )
    first_half = douglas_peucker(open_pts[: far_idx + 1], epsilon)
    second_half = douglas_peucker([*open_pts[far_idx:], p0], epsilon)
    merged = first_half[:-1] + second_half
    if len(merged) < 4:
        return ring
    if merged[0] != merged[-1]:
        merged.append(merged[0])
    return merged


def signed_ring_area(ring: list[tuple[float, float]]) -> float:
    """Shoelace signed area (>0 for CCW in standard Cartesian x-right, y-up)."""
    area2 = 0.0
    for i in range(len(ring) - 1):
        x1, y1 = ring[i]
        x2, y2 = ring[i + 1]
        area2 += x1 * y2 - x2 * y1
    return 0.5 * area2


def _remove_collinear(ring: list[tuple[float, float]]) -> list[tuple[float, float]]:
    """Drop redundant intermediate vertices along straight grid edges."""
    if len(ring) <= 4:
        return ring
    pts = ring[:-1]
    out: list[tuple[float, float]] = []
    n = len(pts)
    for i in range(n):
        prev_pt = pts[(i - 1) % n]
        cur_pt = pts[i]
        next_pt = pts[(i + 1) % n]
        cross = (cur_pt[0] - prev_pt[0]) * (next_pt[1] - cur_pt[1]) - (
            cur_pt[1] - prev_pt[1]
        ) * (next_pt[0] - cur_pt[0])
        if cross != 0:
            out.append(cur_pt)
    if len(out) < 3:
        return ring
    out.append(out[0])
    return out


def extract_connected_components(
    mask: Any, min_pixels: int = 1
) -> list[tuple[int, list[tuple[int, int]]]]:
    """4-connected component labeling; returns `(pixel_count, [(r, c), ...])` sorted descending."""
    import numpy as np

    grid = np.asarray(mask, dtype=bool)
    nrows, ncols = grid.shape
    visited = np.zeros_like(grid, dtype=bool)
    components: list[tuple[int, list[tuple[int, int]]]] = []

    ys, xs = np.nonzero(grid)
    for r0, c0 in zip(ys.tolist(), xs.tolist(), strict=True):
        if visited[r0, c0]:
            continue
        stack = [(r0, c0)]
        visited[r0, c0] = True
        pixels: list[tuple[int, int]] = []
        while stack:
            r, c = stack.pop()
            pixels.append((r, c))
            if r > 0 and grid[r - 1, c] and not visited[r - 1, c]:
                visited[r - 1, c] = True
                stack.append((r - 1, c))
            if r + 1 < nrows and grid[r + 1, c] and not visited[r + 1, c]:
                visited[r + 1, c] = True
                stack.append((r + 1, c))
            if c > 0 and grid[r, c - 1] and not visited[r, c - 1]:
                visited[r, c - 1] = True
                stack.append((r, c - 1))
            if c + 1 < ncols and grid[r, c + 1] and not visited[r, c + 1]:
                visited[r, c + 1] = True
                stack.append((r, c + 1))
        if len(pixels) >= min_pixels:
            components.append((len(pixels), pixels))

    components.sort(key=lambda item: -item[0])
    return components


def trace_component_rings(
    pixels: list[tuple[int, int]],
) -> list[list[tuple[int, int]]]:
    """Trace closed pixel-corner boundary rings `(col_corner, row_corner)` for a component."""
    pix_set = set(pixels)
    outgoing: dict[tuple[int, int], list[tuple[int, int]]] = defaultdict(list)

    for r, c in pixels:
        if (r - 1, c) not in pix_set:
            outgoing[(c + 1, r)].append((c, r))
        if (r + 1, c) not in pix_set:
            outgoing[(c, r + 1)].append((c + 1, r + 1))
        if (r, c - 1) not in pix_set:
            outgoing[(c, r)].append((c, r + 1))
        if (r, c + 1) not in pix_set:
            outgoing[(c + 1, r + 1)].append((c + 1, r))

    rings: list[list[tuple[int, int]]] = []
    for start in sorted(outgoing.keys()):
        while outgoing[start]:
            nxt = outgoing[start].pop()
            ring = [start, nxt]
            prev = start
            cur = nxt
            while cur != start:
                candidates = outgoing[cur]
                if len(candidates) == 1:
                    chosen = candidates.pop()
                else:
                    dx = cur[0] - prev[0]
                    dy = cur[1] - prev[1]
                    preferred = [(dy, -dx), (dx, dy), (-dy, dx)]
                    chosen = candidates[0]
                    for pdx, pdy in preferred:
                        target = (cur[0] + pdx, cur[1] + pdy)
                        if target in candidates:
                            chosen = target
                            break
                    candidates.remove(chosen)
                ring.append(chosen)
                prev, cur = cur, chosen
            rings.append(_remove_collinear(ring))
    return rings


def polygonize_mask(
    mask: Any,
    corner_to_xy: Callable[[float, float], tuple[float, float]],
    xy_to_lonlat: Callable[[float, float], tuple[float, float]],
    *,
    min_pixels: int = 4,
    simplify_epsilon: float = 0.0,
    min_hole_area: float = 0.0,
    coord_decimals: int = 5,
    max_components: int | None = None,
) -> list[dict[str, Any]]:
    """Convert a 2D boolean mask into RFC-7946 GeoJSON Polygon dicts."""
    components = extract_connected_components(mask, min_pixels=min_pixels)
    if max_components is not None:
        components = components[:max_components]

    polygons: list[dict[str, Any]] = []
    for pixel_count, pixels in components:
        raw_rings = trace_component_rings(pixels)
        exterior: list[tuple[float, float]] | None = None
        holes: list[list[tuple[float, float]]] = []

        for grid_ring in raw_rings:
            xy_ring = [corner_to_xy(float(c), float(r)) for c, r in grid_ring]
            if simplify_epsilon > 0.0:
                xy_ring = simplify_closed_ring(xy_ring, simplify_epsilon)
            area = signed_ring_area(xy_ring)
            if math.isclose(area, 0.0, abs_tol=1e-9):
                continue
            if area > 0.0:
                if exterior is None or abs(area) > abs(signed_ring_area(exterior)):
                    exterior = xy_ring
            elif abs(area) >= min_hole_area:
                holes.append(xy_ring)

        if exterior is None or len(exterior) < 4:
            continue

        def _to_geojson_ring(
            xy_pts: list[tuple[float, float]], *, want_ccw: bool
        ) -> list[list[float]]:
            lonlat = [xy_to_lonlat(x, y) for x, y in xy_pts]
            area_ll = signed_ring_area(lonlat)
            if (want_ccw and area_ll < 0.0) or (not want_ccw and area_ll > 0.0):
                lonlat.reverse()
            coords = [[round(lo, coord_decimals), round(la, coord_decimals)] for lo, la in lonlat]
            if coords[0] != coords[-1]:
                coords.append(coords[0])
            return coords

        ring_coords = [_to_geojson_ring(exterior, want_ccw=True)]
        for hole in holes:
            if len(hole) >= 4:
                ring_coords.append(_to_geojson_ring(hole, want_ccw=False))

        polygons.append(
            {
                "pixel_count": pixel_count,
                "geometry": {
                    "type": "Polygon",
                    "coordinates": ring_coords,
                },
            }
        )
    return polygons
