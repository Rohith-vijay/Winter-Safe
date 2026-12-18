"""Small geometry helpers: distances on the Earth and "where along this road is that point?"."""
from __future__ import annotations

import math

R_M = 6_371_000.0


def haversine_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lon2 - lon1)
    h = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * R_M * math.asin(math.sqrt(h))


def locate(lat: float, lon: float, pts: list) -> dict:
    """Nearest point on a polyline [[lat, lon], ...]: distance to it (m) and how far along the line it is (km).

    Uses a local flat projection per segment; good to a few metres over the few km a segment spans."""
    best = {"dist_m": float("inf"), "km": 0.0, "index": 0}
    along = 0.0
    for i, (a, b) in enumerate(zip(pts, pts[1:])):
        (la1, lo1), (la2, lo2) = a[:2], b[:2]
        kx = math.cos(math.radians((la1 + la2) / 2)) * R_M * math.pi / 180
        ky = R_M * math.pi / 180
        ax, ay = (lo1 - lon) * kx, (la1 - lat) * ky
        bx, by = (lo2 - lon) * kx, (la2 - lat) * ky
        dx, dy = bx - ax, by - ay
        seg = math.hypot(dx, dy)
        t = 0.0 if seg == 0 else max(0.0, min(1.0, -(ax * dx + ay * dy) / seg ** 2))
        d = math.hypot(ax + t * dx, ay + t * dy)
        if d < best["dist_m"]:
            best = {"dist_m": d, "km": (along + t * seg) / 1000, "index": i + (1 if t > 0.5 else 0)}
        along += seg
    if len(pts) == 1:
        best = {"dist_m": haversine_m(lat, lon, *pts[0][:2]), "km": 0.0, "index": 0}
    best["dist_m"] = round(best["dist_m"], 1)
    best["km"] = round(best["km"], 2)
    return best
