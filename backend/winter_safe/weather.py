"""Weather inputs.

Two sources, both free and keyless:
  * Open-Meteo forecast API: hourly temperature, dew point, cloud, wind,
    precipitation, snowfall, snow depth. Includes the past 2 days so we know
    whether the road has been wet recently.
  * aviationweather.gov METAR API: the airport observations the fog model was
    trained on.

Network calls live here only, so every engine module is pure and testable.
"""
from __future__ import annotations

import contextvars
import hashlib
import json
import os
import urllib.parse
import urllib.request
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

import numpy as np

HOURLY = ["temperature_2m", "dew_point_2m", "cloud_cover", "wind_speed_10m",
          "precipitation", "snowfall", "snow_depth", "shortwave_radiation"]
LAPSE_C_PER_M = -0.0065  # standard lapse rate, used to move air temperature to road elevation


@dataclass
class Hourly:
    """Hourly weather series. Times are timezone-aware UTC."""
    time: list[datetime]
    elevation: float          # elevation of the forecast grid cell (m)
    data: dict[str, np.ndarray]

    def at(self, when: datetime, var: str) -> float:
        ts = np.array([t.timestamp() for t in self.time])
        return float(np.interp(when.timestamp(), ts, self.data[var]))

    def sum_before(self, when: datetime, var: str, hours: float) -> float:
        lo = when - timedelta(hours=hours)
        return float(sum(v for t, v in zip(self.time, self.data[var]) if lo <= t <= when and np.isfinite(v)))

    def window(self, start: datetime, end: datetime, var: str) -> np.ndarray:
        return np.array([v for t, v in zip(self.time, self.data[var]) if start <= t <= end])


# Set for ?demo=1 requests: the demo must replay bundled archive files only and never call a live API,
# so it cannot be broken by a rate limit or an outage on judging day.
ARCHIVE_ONLY: contextvars.ContextVar[bool] = contextvars.ContextVar("archive_only", default=False)


class ArchiveMissing(LookupError):
    """A demo request needed data that is not in the bundled archive."""


def _network(url: str) -> None:
    if ARCHIVE_ONLY.get():
        raise ArchiveMissing(f"demo mode reads archived data only, and this is not bundled: {url.split('?')[0]}")


def _get(url: str, timeout: int = 20):
    _network(url)
    req = urllib.request.Request(url, headers={"User-Agent": "winter-safe/0.1"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read())


def parse_open_meteo(doc: dict) -> Hourly:
    h = doc["hourly"]
    times = [datetime.fromisoformat(t).replace(tzinfo=timezone.utc) for t in h["time"]]
    data = {k: np.array([np.nan if v is None else v for v in h.get(k, [None] * len(times))], dtype=float)
            for k in HOURLY}
    return Hourly(times, float(doc.get("elevation", 0.0)), data)


def open_meteo_doc(lat: float, lon: float, days: int = 3) -> dict:
    """Raw Open-Meteo forecast JSON (cached by the caller, see api._shared_fetch)."""
    q = urllib.parse.urlencode({
        "latitude": lat, "longitude": lon, "hourly": ",".join(HOURLY),
        "past_days": 2, "forecast_days": days, "timezone": "UTC", "wind_speed_unit": "ms",
    })
    return _get(f"https://api.open-meteo.com/v1/forecast?{q}")


def open_meteo(lat: float, lon: float, days: int = 3) -> Hourly:
    return parse_open_meteo(open_meteo_doc(lat, lon, days))


CACHE_DIR = os.environ.get("WX_CACHE_DIR", os.path.join(os.path.dirname(__file__), "..", "data", "weather_cache"))


def _cached(url: str):
    """Past weather never changes, so archive responses are cached on disk (and shipped for demo days)."""
    path = os.path.join(CACHE_DIR, hashlib.sha1(url.encode()).hexdigest()[:16] + ".json")
    if os.path.exists(path):
        with open(path) as f:
            return json.load(f)
    doc = _get(url)
    try:
        os.makedirs(CACHE_DIR, exist_ok=True)
        with open(path, "w") as f:
            json.dump(doc, f)
    except OSError:  # read-only filesystem in Lambda: fine, just no cache
        pass
    return doc


def open_meteo_archive(lat: float, lon: float, start: str, end: str) -> Hourly:
    """Past weather (ERA5 reanalysis via Open-Meteo) for replaying a real day, e.g. a reported black-ice day."""
    q = urllib.parse.urlencode({
        "latitude": lat, "longitude": lon, "hourly": ",".join(HOURLY), "start_date": start, "end_date": end,
        "timezone": "UTC", "wind_speed_unit": "ms",
    })
    return parse_open_meteo(_cached(f"https://archive-api.open-meteo.com/v1/archive?{q}"))


def metar_doc(station: str, hours: int = 30) -> list:
    """Raw aviationweather.gov METAR JSON (cached by the caller)."""
    q = urllib.parse.urlencode({"ids": station, "hours": hours, "format": "json"})
    return _get(f"https://aviationweather.gov/api/data/metar?{q}")


def metar(station: str, hours: int = 30, doc: list | None = None) -> list[dict]:
    """Recent METARs as dicts with keys time, temp, dewp, wspd(kt), altim(hPa), visib(m)."""
    rows = []
    for m in (metar_doc(station, hours) if doc is None else doc):
        vis = m.get("visib")
        if isinstance(vis, str):  # e.g. "6+" (statute miles) or "10+"
            vis = float(vis.rstrip("+"))
        rows.append({
            "time": datetime.fromtimestamp(m["obsTime"], tz=timezone.utc),
            "temp": m.get("temp"), "dewp": m.get("dewp"), "wspd": m.get("wspd"),
            "altim": m.get("altim"),
            "visib": None if vis is None else float(vis) * 1609.34,
        })
    return sorted(rows, key=lambda r: r["time"])


def _cached_text(url: str) -> str:
    """Like _cached, for CSV responses (the METAR archive)."""
    path = os.path.join(CACHE_DIR, hashlib.sha1(url.encode()).hexdigest()[:16] + ".csv")
    if os.path.exists(path):
        with open(path, encoding="utf-8") as f:
            return f.read()
    _network(url)
    req = urllib.request.Request(url, headers={"User-Agent": "winter-safe/0.1"})
    with urllib.request.urlopen(req, timeout=60) as r:
        text = r.read().decode()
    try:
        os.makedirs(CACHE_DIR, exist_ok=True)
        with open(path, "w", encoding="utf-8") as f:
            f.write(text)
    except OSError:
        pass
    return text


def metar_archive(station: str, first: str, last: str) -> str:
    """Archived METARs (Iowa Environmental Mesonet CSV, UTC) from `first` to `last` (YYYY-MM-DD).

    Used to replay a real past fog evening and dawn; the same source the fog model was trained on."""
    a, z = datetime.fromisoformat(first), datetime.fromisoformat(last)
    q = (f"station={station}&data=tmpc&data=dwpc&data=sknt&data=alti&data=vsby"
         f"&year1={a.year}&month1={a.month}&day1={a.day}&year2={z.year}&month2={z.month}&day2={z.day}"
         "&tz=Etc/UTC&format=onlycomma&latlon=no&missing=M&trace=T&direct=no&report_type=3&report_type=4")
    return _cached_text(f"https://mesonet.agron.iastate.edu/cgi-bin/request/asos.py?{q}")
