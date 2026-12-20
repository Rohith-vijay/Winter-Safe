"""Zones along a road for the map and the journey playback.

Two kinds:

* Road geometry, the same every day (from the road polyline and the 30 m elevation model already used for ice):
  sharp bends, steep grades, deep corners (sharp bend that stays in shade most of the day).
* Conditions at the moment the vehicle reaches each 200 m stretch (from ice.journey or the fog outlook):
  danger (the stretch is scored "avoid"), skid (surface at or below 0 C with water), fog, slow.

The thresholds below are JUDGEMENT, NOT MEASURED: they come from common road-design rules of thumb, not
from crash data for these roads. The legend and docs/ACCURACY.md say so. Every zone carries the numbers that
triggered it, so the caption can show them.
"""
from __future__ import annotations

from datetime import datetime, timedelta

import numpy as np

from .sun import sun_position, sunlit

# Judgement, not measured (shown in the legend tooltip and docs/ACCURACY.md).
SHARP_BEND_M = 50.0        # bend radius under this is a sharp bend
STEEP_GRADE = 0.07         # 7% grade
DEEP_SHADE_SHARE = 0.7     # shaded for at least 70% of daylight on the plan day
SLOW_KMH = {"sharp_bend": 20, "steep": 30, "shaded_cold": 25, "skid": 15, "fog": 20}
JUDGEMENT = {"sharp_bend_m": SHARP_BEND_M, "steep_grade_pct": round(STEEP_GRADE * 100, 1),
             "deep_shade_share": DEEP_SHADE_SHARE, "slow_kmh": SLOW_KMH, "label": "judgement, not measured"}


def _xy(lat: np.ndarray, lon: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Local metres (equirectangular around the road's mean latitude): fine over a few tens of km."""
    k = np.cos(np.radians(float(np.mean(lat))))
    return np.radians(lon) * 6371000 * k, np.radians(lat) * 6371000


def bend_radius(lat: np.ndarray, lon: np.ndarray, span: int = 1) -> np.ndarray:
    """Radius (m) of the circle through each point and its neighbours `span` points away (inf on straights)."""
    x, y = _xy(np.asarray(lat, float), np.asarray(lon, float))
    n = len(x)
    r = np.full(n, np.inf)
    for i in range(span, n - span):
        ax, ay, bx, by, cx, cy = x[i - span], y[i - span], x[i], y[i], x[i + span], y[i + span]
        a, b, c = np.hypot(bx - cx, by - cy), np.hypot(ax - cx, ay - cy), np.hypot(ax - bx, ay - by)
        area2 = abs((bx - ax) * (cy - ay) - (cx - ax) * (by - ay))
        if area2 > 1e-6:
            r[i] = a * b * c / (2 * area2)
    return r


def grade(z: np.ndarray, dist: np.ndarray, span: int = 2) -> np.ndarray:
    """Absolute grade over +/- span points (about 200 m at 50 m spacing): smooths elevation-model noise."""
    z, dist = np.asarray(z, float), np.asarray(dist, float)
    g = np.zeros(len(z))
    for i in range(len(z)):
        lo, hi = max(0, i - span), min(len(z) - 1, i + span)
        if dist[hi] > dist[lo]:
            g[i] = abs(z[hi] - z[lo]) / (dist[hi] - dist[lo])
    return g


def shade_share(road, day_start: datetime, step_min: int = 30) -> np.ndarray:
    """Share of daylight (sun above 0 degrees) each point spends behind the terrain horizon on that day."""
    lat, lon = float(road.lat.mean()), float(road.lon.mean())
    lit, n = np.zeros(len(road.dist)), 0
    t = day_start.replace(hour=0, minute=0, second=0, microsecond=0)
    for _ in range(24 * 60 // step_min):
        az, el = sun_position(t, lat, lon)
        if el > 0:
            lit += sunlit(road.horizon, az, el)
            n += 1
        t += timedelta(minutes=step_min)
    return 1 - lit / n if n else np.ones(len(road.dist))


def road_geometry(road, day: datetime) -> list[dict]:
    """Static zones for every 50 m point of a mountain road (merged later per 200 m stretch)."""
    r = bend_radius(road.lat, road.lon)
    g = grade(road.z, road.dist)
    sh = shade_share(road, day)
    out = []
    for i in range(len(road.dist)):
        z = []
        if r[i] < SHARP_BEND_M:
            z.append("sharp_bend")
            if sh[i] >= DEEP_SHADE_SHARE:
                z.append("deep_corner")
        if g[i] > STEEP_GRADE:
            z.append("steep")
        out.append({"radius_m": None if not np.isfinite(r[i]) else int(r[i]),   # floor: 49.6 m shows as 49
                    "grade_pct": round(float(g[i]) * 100, 1), "shade_share": round(float(sh[i]), 2), "zones": z})
    return out


def stretch_zones(seg: dict, geo: list[dict], water_wet: bool) -> list[str]:
    """Zones for one 200 m stretch of an ice journey, at the time the vehicle reaches it."""
    z = set()
    for g in geo:
        z |= set(g["zones"])
    if seg["level"] == "high":
        z.add("danger")
    if seg["surface_c"] <= 0 and water_wet:
        z.add("skid")
    if not seg["sunlit"] and seg["surface_c"] <= 2.5:   # shaded and within the +/-2 C error of freezing
        z.add("shaded_cold")
    if z & {"sharp_bend", "steep", "shaded_cold"} and "danger" not in z:
        z.add("slow")
    return sorted(z)


def caption(seg: dict, zones: list[str], geo: list[dict]) -> str | None:
    """Short playback caption, built only from the stretch's own numbers."""
    if not zones:
        return None
    parts = []
    radius = min((g["radius_m"] for g in geo if g["radius_m"] is not None), default=None)
    if "deep_corner" in zones:
        parts.append("deep shaded corner")
    elif "sharp_bend" in zones and radius is not None:
        parts.append(f"sharp bend (radius about {radius} m)")
    if "steep" in zones:
        parts.append(f"steep ({max(g['grade_pct'] for g in geo):.0f}% grade)")
    if "shaded_cold" in zones and "deep_corner" not in zones:
        parts.append("in shade")
    if "surface_c" in seg:
        parts.append(f"road about {seg['surface_c']:+.0f} °C")
    if "skid" in zones:
        parts.append("ice likely, skid risk")
    if "fog" in zones:
        parts.append("fog likely")
    slow = min((SLOW_KMH[k] for k in zones if k in SLOW_KMH), default=None)
    text = f"km {seg['km']:.1f}: " + ", ".join(parts)
    if slow and "danger" not in zones:
        text += f", slow to {slow}"
    elif "danger" in zones:
        text += ", avoid at this time if you can"
    return text


COLDEST_N = 15            # judgement: how many stretches to flag as the coldest of the drive
COLDEST_MAX_C = 0.5       # only stretches at or below this surface temperature can be flagged


def mark_coldest(stretches: list[dict], n: int = COLDEST_N) -> None:
    """Flag the n coldest stretches (surface at or below 0.5 C) with the 'coldest' zone, in place.

    When every stretch is already 'danger' (a dawn start after snow), this still shows where it is worst."""
    cold = sorted((s for s in stretches if s.get("surface_c") is not None and s["surface_c"] <= COLDEST_MAX_C),
                  key=lambda s: s["surface_c"])[:n]
    for s in cold:
        s["zones"].append("coldest")
