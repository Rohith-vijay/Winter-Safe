"""Sun position and terrain shading without heavy dependencies.

Why this exists: the ice engine needs to know whether each 50 m piece of road
is in sunlight at a given minute. Doing ray-casting over a terrain model at
request time is slow and needs a 100 MB elevation file in Lambda. Instead we
precompute, once per road, the *horizon angle* in 36 compass directions for
every road point (scripts/build_road.py). At runtime a point is sunlit when
the sun's elevation is above the horizon in the sun's direction: one lookup.

Sun position uses the NOAA approximation (accurate to about 0.01 degrees for
our purpose), so Lambda does not need pvlib.
"""
from __future__ import annotations

import math
from datetime import datetime, timezone

import numpy as np


def sun_position(when: datetime, lat: float, lon: float) -> tuple[float, float]:
    """Return (azimuth_deg clockwise from north, elevation_deg) for a UTC-aware time."""
    if when.tzinfo is None:
        raise ValueError("time must be timezone-aware")
    t = when.astimezone(timezone.utc)
    doy = t.timetuple().tm_yday
    hour = t.hour + t.minute / 60 + t.second / 3600
    g = 2 * math.pi / 365 * (doy - 1 + (hour - 12) / 24)
    eqtime = 229.18 * (0.000075 + 0.001868 * math.cos(g) - 0.032077 * math.sin(g)
                       - 0.014615 * math.cos(2 * g) - 0.040849 * math.sin(2 * g))
    decl = (0.006918 - 0.399912 * math.cos(g) + 0.070257 * math.sin(g)
            - 0.006758 * math.cos(2 * g) + 0.000907 * math.sin(2 * g)
            - 0.002697 * math.cos(3 * g) + 0.00148 * math.sin(3 * g))
    tst = hour * 60 + eqtime + 4 * lon  # true solar time, minutes
    ha = math.radians(tst / 4 - 180)
    phi = math.radians(lat)
    cos_zen = math.sin(phi) * math.sin(decl) + math.cos(phi) * math.cos(decl) * math.cos(ha)
    zen = math.acos(max(-1.0, min(1.0, cos_zen)))
    elev = 90 - math.degrees(zen)
    az = math.degrees(math.atan2(math.sin(ha), math.cos(ha) * math.sin(phi) - math.tan(decl) * math.cos(phi))) + 180
    return az % 360, elev


def sunlit(horizon: np.ndarray, az: float, elev: float) -> np.ndarray:
    """horizon: (n_points, 36) horizon angles in degrees at 0,10,...,350 deg azimuth.

    Returns a boolean array: True where the sun clears the local horizon.
    Linear interpolation between the two nearest directions.
    """
    if elev <= 0:
        return np.zeros(horizon.shape[0], dtype=bool)
    k = az / 10.0
    i0 = int(math.floor(k)) % 36
    i1 = (i0 + 1) % 36
    f = k - math.floor(k)
    h = horizon[:, i0] * (1 - f) + horizon[:, i1] * f
    return elev > h


def sky_view_factor(horizon: np.ndarray) -> np.ndarray:
    """Fraction of the sky hemisphere visible from each point (1 = open, 0 = enclosed).

    Standard isotropic approximation: SVF = mean over directions of cos^2(horizon).
    Low SVF means less night-time cooling *and* less daytime sun; it is one of the
    strongest controls on night road-surface temperature in the literature.
    """
    h = np.radians(np.clip(horizon, 0, 90))
    return np.mean(np.cos(h) ** 2, axis=1)
