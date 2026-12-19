"""'Winter now': a coarse grid over north India showing where the forecast model has fog or snow.

This is weather-model output (Open-Meteo, best-match model), not observations and not our fog model.
Model visibility is crude: on the Lucknow replay morning (17 Dec 2025) it said about 4 km while the airport
measured 48 m. So the map only says where the model itself expects low visibility or snowfall, as a way
into a trip. Every trip plan still uses its own engines.

Live: one multi-point forecast request, shared for an hour (api._shared_fetch).
Demo: the same request against the historical-forecast archive for DEMO_AT, cached on disk and shipped.
"""
from __future__ import annotations

import urllib.parse
from datetime import datetime, timedelta, timezone

from .weather import _cached, _get

IST = timezone(timedelta(hours=5, minutes=30))
DEMO_AT = datetime(2026, 1, 21, 8, 0, tzinfo=IST)     # the Gurez replay morning
# 1.5 degree grid over north India: the Indo-Gangetic plain, Himachal, Uttarakhand and Kashmir.
LATS = [round(20.0 + 1.5 * i, 2) for i in range(12)]   # 20.0 .. 36.5
LONS = [round(70.0 + 1.5 * j, 2) for j in range(15)]   # 70.0 .. 91.0
VARS = "visibility,snowfall,temperature_2m"
FOG_M = 1000          # model visibility under 1 km is drawn as fog
SNOW_CM_H = 0.1       # model snowfall of 0.1 cm/h or more is drawn as snow

# Where each trip starts, so a click on the map can open it.
REGIONS = [
    {"trip": "lko-bus-3", "name": "Lucknow", "lat": 26.85, "lon": 80.95, "hazard": "fog"},
    {"trip": "shimla-theog-day", "name": "Shimla", "lat": 31.10, "lon": 77.17, "hazard": "ice"},
    {"trip": "gurez-move-g9", "name": "Gurez", "lat": 34.63, "lon": 74.83, "hazard": "snow"},
]


def _points():
    return [(la, lo) for la in LATS for lo in LONS]


def _query(**extra) -> str:
    pts = _points()
    return urllib.parse.urlencode({
        "latitude": ",".join(str(p[0]) for p in pts), "longitude": ",".join(str(p[1]) for p in pts),
        "hourly": VARS, "timezone": "UTC", **extra})


def live_doc() -> list:
    return _get(f"https://api.open-meteo.com/v1/forecast?{_query(forecast_days=2)}", timeout=30)


def demo_doc() -> list:
    d = DEMO_AT.astimezone(timezone.utc).date().isoformat()
    return _cached(f"https://historical-forecast-api.open-meteo.com/v1/forecast?{_query(start_date=d, end_date=d)}")


def summarise(doc, at: datetime, regions=REGIONS) -> dict:
    """One cell per grid point at the hour nearest `at`, with fog and snow flags from the thresholds above."""
    docs = doc if isinstance(doc, list) else [doc]
    want = at.astimezone(timezone.utc).replace(tzinfo=None)
    cells = []
    for (la, lo), d in zip(_points(), docs):
        h = d.get("hourly", {})
        times = [datetime.fromisoformat(t) for t in h.get("time", [])]
        if not times:
            continue
        k = min(range(len(times)), key=lambda i: abs(times[i] - want))
        vis, snow, temp = (h.get(v, [None] * len(times))[k] for v in ("visibility", "snowfall", "temperature_2m"))
        cells.append({"lat": la, "lon": lo, "vis_m": vis, "snow_cm_h": snow, "temp_c": temp,
                      "fog": vis is not None and vis < FOG_M, "snow": snow is not None and snow >= SNOW_CM_H})
    return {
        "at": at.isoformat(), "cells": cells, "regions": regions,
        "counts": {"fog": sum(c["fog"] for c in cells), "snow": sum(c["snow"] for c in cells), "cells": len(cells)},
        "thresholds": {"fog_vis_m": FOG_M, "snow_cm_h": SNOW_CM_H, "label": "judgement, not measured"},
        "source": "Open-Meteo forecast model (best match), 1.5 degree grid. Model output, not observations.",
    }
