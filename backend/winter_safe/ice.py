"""Ice caution along a mountain road for a given departure time.

What it does
------------
For each 50 m point the car will pass, at the minute it will get there, it
estimates the road SURFACE temperature (not air temperature) and checks
whether ice can exist there: surface at or below freezing AND water available
(recent rain or snow, melt from snow cover, or frost from humid air).

Why surface temperature: black ice forms on the road, and a shaded road can be
several degrees colder than the air above it. Road-weather models (e.g. the
open-source RoadSurf library from the Finnish Meteorological Institute) solve a
full surface energy balance. We do not have their inputs (pavement sensors,
radiation measurements), so this is a deliberately simple version of the same
balance with the two terms that terrain controls most:

  * Night/shade cooling: a road that sees open sky loses heat by long-wave
    radiation and falls below air temperature on clear, calm nights. Scaled by
    sky-view factor, clear-sky fraction and calm wind.
  * Solar gain: a road in direct sun warms above air temperature. Scaled by the
    sun's elevation, cloud and how long that point has been sunlit today.

Constants are set from published ranges (clear calm nights: surface 2-5 C below
air; sunlit pavement several C above air in winter) and from our own check:
Landsat surface temperatures near Shimla showed shaded road points about 6 C
colder than sunlit ones in the afternoon. They are NOT calibrated against
pavement sensors; the API therefore returns a range, never a single "safe"
answer.
"""
from __future__ import annotations

import json
import math
import os
from dataclasses import dataclass
from datetime import datetime, timedelta

import numpy as np

from .sun import sky_view_factor, sun_position, sunlit
from .weather import LAPSE_C_PER_M, Hourly

DATA_DIR = os.path.join(os.path.dirname(__file__), "..", "data", "roads")

# Energy-balance-lite constants (see module docstring)
MAX_NIGHT_COOLING_C = 4.0     # clear, calm, open sky
MAX_SOLAR_GAIN_C = 7.0        # high sun, clear sky, sunlit for 2+ hours
SUN_WARMUP_HOURS = 2.0        # pavement needs time in sun before it warms fully
UNCERTAINTY_C = 2.0           # +/- band reported with every estimate
FREEZE_MARGIN_C = 0.5         # treat 0.5 C as freezing to cover sensor/forecast error
WET_HOURS = 48                # rain or snow in the last 48 h means water may remain


@dataclass
class Road:
    id: str
    name: str
    dist: np.ndarray      # m from start
    lat: np.ndarray
    lon: np.ndarray
    z: np.ndarray
    horizon: np.ndarray   # (n, 36)
    svf: np.ndarray

    @classmethod
    def load(cls, road_id: str, data_dir: str = DATA_DIR) -> "Road":
        safe = "".join(c for c in road_id if c.isalnum() or c == "-")
        with open(os.path.join(data_dir, f"{safe}.json")) as f:
            doc = json.load(f)
        p = doc["points"]
        hz = np.array([q["h"] for q in p], dtype=float)
        return cls(doc["id"], doc["name"], np.array([q["d"] for q in p], float),
                   np.array([q["lat"] for q in p]), np.array([q["lon"] for q in p]),
                   np.array([q["z"] for q in p], float), hz, sky_view_factor(hz))


def list_roads(data_dir: str = DATA_DIR) -> list[dict]:
    out = []
    for f in sorted(os.listdir(data_dir)):
        if f.endswith(".json"):
            with open(os.path.join(data_dir, f)) as fh:
                d = json.load(fh)
            out.append({"id": d["id"], "name": d["name"], "length_km": round(d["points"][-1]["d"] / 1000, 1)})
    return out


def sun_hours_before(road: Road, when: datetime, step_min: int = 10) -> np.ndarray:
    """Hours each point has been in direct sun today, up to `when`."""
    lat, lon = float(road.lat.mean()), float(road.lon.mean())
    start = when - timedelta(hours=12)
    hours = np.zeros(len(road.dist))
    t = start
    while t <= when:
        az, el = sun_position(t, lat, lon)
        if el > 0:
            hours += sunlit(road.horizon, az, el) * step_min / 60
        t += timedelta(minutes=step_min)
    return hours


def surface_temperature(road: Road, idx: np.ndarray, when: datetime, wx: Hourly,
                        sun_hours: np.ndarray) -> np.ndarray:
    """Estimated road surface temperature (C) at points `idx` at time `when`."""
    t_air = wx.at(when, "temperature_2m") + LAPSE_C_PER_M * (road.z[idx] - wx.elevation)
    cloud = np.clip(wx.at(when, "cloud_cover") / 100, 0, 1)
    wind = max(wx.at(when, "wind_speed_10m"), 0.0)
    calm = 1 / (1 + wind / 3)  # strong wind mixes air and limits surface cooling
    lat, lon = float(road.lat.mean()), float(road.lon.mean())
    az, el = sun_position(when, lat, lon)
    lit = sunlit(road.horizon[idx], az, el)
    cooling = MAX_NIGHT_COOLING_C * road.svf[idx] * (1 - 0.8 * cloud) * calm
    warm = np.clip(sun_hours[idx] / SUN_WARMUP_HOURS, 0, 1)
    gain = MAX_SOLAR_GAIN_C * max(math.sin(math.radians(max(el, 0))), 0) / math.sin(math.radians(45)) \
        * (1 - 0.75 * cloud) * warm * lit
    # A sunlit road stops radiating below air temperature; a shaded one keeps cooling.
    return t_air - cooling * (1 - lit * warm) + gain


def water_signal(wx: Hourly, when: datetime) -> dict:
    rain = wx.sum_before(when, "precipitation", WET_HOURS)
    snow = wx.sum_before(when, "snowfall", WET_HOURS)
    depth = wx.at(when, "snow_depth")
    return {"precip_48h_mm": round(rain, 1), "snowfall_48h_cm": round(snow, 1),
            "snow_depth_m": round(depth, 2) if np.isfinite(depth) else None,
            "wet": bool(rain >= 0.5 or snow >= 0.5 or (np.isfinite(depth) and depth > 0.02))}


def journey(road: Road, wx: Hourly, depart: datetime, speed_kmh: float = 25.0,
            reverse: bool = False, segment_m: float = 200.0) -> dict:
    """Ice caution for each 200 m segment at the time the car reaches it."""
    order = np.arange(len(road.dist))[::-1] if reverse else np.arange(len(road.dist))
    d = np.abs(road.dist[order] - road.dist[order[0]])
    arrive = [depart + timedelta(hours=float(x) / 1000 / speed_kmh) for x in d]
    sun_h = sun_hours_before(road, arrive[len(arrive) // 2])
    segments = []
    n_per = max(1, int(round(segment_m / 50)))
    for s in range(0, len(order), n_per):
        idx = order[s:s + n_per]
        when = arrive[s]
        rst = surface_temperature(road, idx, when, wx, sun_h)
        dew = wx.at(when, "dew_point_2m") + LAPSE_C_PER_M * (float(road.z[idx].mean()) - wx.elevation)
        water = water_signal(wx, when)
        cold = float(rst.min())
        frost = cold <= FREEZE_MARGIN_C and cold < dew
        freezing = cold <= FREEZE_MARGIN_C
        near = cold <= FREEZE_MARGIN_C + UNCERTAINTY_C
        if freezing and (water["wet"] or frost):
            level, why = "high", "surface likely at or below freezing with water available" + (" (frost possible)" if frost else "")
        elif near and (water["wet"] or cold - UNCERTAINTY_C < dew):
            level, why = "caution", "surface may reach freezing within the forecast error"
        else:
            level, why = "none", "no ice signal from this model"
        az, el = sun_position(when, float(road.lat.mean()), float(road.lon.mean()))
        segments.append({
            "km": round(d[s] / 1000, 2), "lat": float(road.lat[idx[0]]), "lon": float(road.lon[idx[0]]),
            "arrive": when.isoformat(), "sunlit": bool(sunlit(road.horizon[idx], az, el).mean() >= 0.5),
            "surface_c": round(cold, 1), "surface_range_c": [round(cold - UNCERTAINTY_C, 1), round(cold + UNCERTAINTY_C, 1)],
            "level": level, "reason": why,
        })
    counts = {k: sum(1 for x in segments if x["level"] == k) for k in ("high", "caution", "none")}
    return {
        "road": road.id, "depart": depart.isoformat(), "speed_kmh": speed_kmh, "reverse": reverse,
        "arrive": arrive[-1].isoformat(), "segments": segments, "counts": counts,
        "shaded_share": round(1 - np.mean([x["sunlit"] for x in segments]), 2),
        "water": water_signal(wx, depart),
        "limits": "Estimates road surface temperature from terrain shade and forecast weather. "
                  "It does not detect ice. Absence of a signal does not mean the road is clear.",
    }


def best_departure(road: Road, wx: Hourly, day_start: datetime, day_end: datetime,
                   step_min: int = 30, **kw) -> dict:
    """Try departures across the day and rank them by ice caution, then by arriving before dark."""
    options = []
    t = day_start
    while t <= day_end:
        j = journey(road, wx, t, **kw)
        arrive = datetime.fromisoformat(j["arrive"])
        _, el = sun_position(arrive, float(road.lat.mean()), float(road.lon.mean()))
        options.append({"depart": t.isoformat(), "high": j["counts"]["high"], "caution": j["counts"]["caution"],
                        "shaded_share": j["shaded_share"], "arrive_in_daylight": el > 3})
        t += timedelta(minutes=step_min)
    ranked = sorted(options, key=lambda o: (not o["arrive_in_daylight"], o["high"], o["caution"], o["shaded_share"]))
    return {"best": ranked[0], "options": options}
