"""Build a road file: points every 50 m with their terrain horizon in 36 directions.

Run once per road (offline, on a laptop). The output JSON is small (~200 KB)
and is what the Lambda reads, so the API never touches the elevation model.

Data:
  * Road geometry: OpenStreetMap (api.openstreetmap.org), shortest drivable path
    between two points.
  * Terrain: Copernicus GLO-30 DEM (30 m), public on AWS:
    s3://copernicus-dem-30m (no account needed).

Usage:
  python scripts/build_road.py dhalli-theog "Dhalli to Theog (Shimla)" \
      31.1090 77.2060 31.1200 77.3500 --cache ./.cache
"""
from __future__ import annotations

import argparse
import heapq
import json
import math
import os
import time
import xml.etree.ElementTree as ET

import numpy as np
import rasterio
import requests
from rasterio.merge import merge
from scipy.ndimage import map_coordinates

ROAD_TYPES = {"trunk": 1.0, "primary": 1.0, "secondary": 1.1, "tertiary": 1.5,
              "unclassified": 1.5, "residential": 1.5}
AZIMUTHS = np.arange(0, 360, 10)
STEP_M = 50.0


def dem_tile(lat: int, lon: int, cache: str) -> str:
    name = f"Copernicus_DSM_COG_10_N{lat:02d}_00_E{lon:03d}_00_DEM"
    path = os.path.join(cache, f"d_{lat}_{lon}.tif")
    if not os.path.exists(path):
        r = requests.get(f"https://copernicus-dem-30m.s3.amazonaws.com/{name}/{name}.tif", timeout=180)
        r.raise_for_status()
        with open(path, "wb") as f:
            f.write(r.content)
    return path


def osm_files(bbox: tuple, cache: str, depth: int = 0) -> list[str]:
    path = os.path.join(cache, "o_%.3f_%.3f_%.3f_%.3f.osm" % bbox)
    if os.path.exists(path):
        return [path]
    for _ in range(3):
        r = requests.get("https://api.openstreetmap.org/api/0.6/map?bbox=%f,%f,%f,%f" % bbox,
                         headers={"User-Agent": "winter-safe-hackathon"}, timeout=180)
        if r.ok:
            with open(path, "wb") as f:
                f.write(r.content)
            return [path]
        if r.status_code == 400 and depth < 4:  # area too large: split in four
            mx, my = (bbox[0] + bbox[2]) / 2, (bbox[1] + bbox[3]) / 2
            parts = [(bbox[0], bbox[1], mx, my), (mx, bbox[1], bbox[2], my),
                     (bbox[0], my, mx, bbox[3]), (mx, my, bbox[2], bbox[3])]
            return sum((osm_files(p, cache, depth + 1) for p in parts), [])
        time.sleep(4)
    raise RuntimeError(f"OSM download failed for {bbox}")


def route(start, end, cache):
    kx = 111.32e3 * math.cos(math.radians(start[0]))
    dist = lambda p, q: math.hypot((p[0] - q[0]) * 111.2e3, (p[1] - q[1]) * kx)
    m = 0.03
    bbox = (min(start[1], end[1]) - m, min(start[0], end[0]) - m,
            max(start[1], end[1]) + m, max(start[0], end[0]) + m)
    nodes, graph = {}, {}
    # Two passes: every node first, then the ways, so a way that crosses a download tile's edge keeps
    # the nodes that came in the neighbouring tile.
    roots = [ET.parse(f).getroot() for f in osm_files(bbox, cache)]
    for root in roots:
        for n in root.iter("node"):
            nodes[n.get("id")] = (float(n.get("lat")), float(n.get("lon")))
    for root in roots:
        for w in root.iter("way"):
            tags = {t.get("k"): t.get("v") for t in w.iter("tag")}
            weight = ROAD_TYPES.get(tags.get("highway"))
            if weight is None or tags.get("tunnel") == "yes":
                continue  # tunnels have no sun or sky; exclude them from routing
            ids = [nd.get("ref") for nd in w.iter("nd") if nd.get("ref") in nodes]
            for a, b in zip(ids, ids[1:]):
                d = dist(nodes[a], nodes[b]) * weight
                graph.setdefault(a, set()).add((b, d))
                graph.setdefault(b, set()).add((a, d))
    # Snap both ends onto the largest connected road network, so a nearby fragment (a cut way at the
    # edge of the download, a private track) cannot leave the two ends unconnected.
    seen, main = set(), set()
    for root_id in graph:
        if root_id in seen:
            continue
        comp, stack = set(), [root_id]
        while stack:
            u = stack.pop()
            if u in comp:
                continue
            comp.add(u)
            stack.extend(v for v, _ in graph[u] if v not in comp)
        seen |= comp
        if len(comp) > len(main):
            main = comp
    s = min(main, key=lambda i: dist(nodes[i], start))
    e = min(main, key=lambda i: dist(nodes[i], end))
    best, prev, queue = {s: 0.0}, {}, [(0.0, s)]
    while queue:  # Dijkstra
        d, u = heapq.heappop(queue)
        if d > best[u]:
            continue
        for v, w in graph[u]:
            if d + w < best.get(v, 1e18):
                best[v], prev[v] = d + w, u
                heapq.heappush(queue, (d + w, v))
    path = [e]
    while path[-1] != s:
        path.append(prev[path[-1]])
    pts = [nodes[i] for i in reversed(path)]
    cum = np.r_[0, np.cumsum([dist(a, b) for a, b in zip(pts, pts[1:])])]
    x = np.arange(0, cum[-1], STEP_M)
    return x, np.interp(x, cum, [p[0] for p in pts]), np.interp(x, cum, [p[1] for p in pts]), kx


def horizons(la, lo, kx, cache):
    tiles = [dem_tile(a, o, cache) for a in range(int(la.min() - 0.12), int(la.max() + 0.12) + 1)
             for o in range(int(lo.min() - 0.15), int(lo.max() + 0.15) + 1)]
    srcs = [rasterio.open(t) for t in tiles if os.path.getsize(t) > 1000]
    z, tr = merge(srcs)
    z = z[0]
    ev = lambda a, o: map_coordinates(z, [(a - tr.f) / tr.e - 0.5, (o - tr.c) / tr.a - 0.5], order=1, mode="nearest")
    z0 = ev(la, lo)
    ranges = np.r_[np.arange(60, 3000, 30), np.arange(3000, 16000, 90)]
    out = np.zeros((len(la), len(AZIMUTHS)))
    for j, az in enumerate(np.radians(AZIMUTHS)):
        a = la[:, None] + ranges * np.cos(az) / 111.2e3
        o = lo[:, None] + ranges * np.sin(az) / kx
        rise = ev(a.ravel(), o.ravel()).reshape(a.shape) - z0[:, None] - 1.5
        rise -= ranges ** 2 / (2 * 6.371e6) * 0.87  # earth curvature + refraction
        out[:, j] = np.degrees(np.arctan2(rise, ranges)).max(axis=1)
    return z0, np.clip(out, 0, 90)


def main():
    p = argparse.ArgumentParser()
    p.add_argument("road_id")
    p.add_argument("name")
    p.add_argument("lat1", type=float)
    p.add_argument("lon1", type=float)
    p.add_argument("lat2", type=float)
    p.add_argument("lon2", type=float)
    p.add_argument("--cache", default=".cache")
    p.add_argument("--out", default=os.path.join(os.path.dirname(__file__), "..", "data", "roads"))
    a = p.parse_args()
    os.makedirs(a.cache, exist_ok=True)
    os.makedirs(a.out, exist_ok=True)
    x, la, lo, kx = route((a.lat1, a.lon1), (a.lat2, a.lon2), a.cache)
    z, hz = horizons(la, lo, kx, a.cache)
    doc = {
        "id": a.road_id, "name": a.name, "step_m": STEP_M,
        "source": "OpenStreetMap road geometry; Copernicus GLO-30 DEM horizons",
        "points": [{"d": round(float(d)), "lat": round(float(y), 5), "lon": round(float(xx), 5),
                    "z": round(float(e)), "h": [round(float(v), 1) for v in row]}
                   for d, y, xx, e, row in zip(x, la, lo, z, hz)],
    }
    path = os.path.join(a.out, f"{a.road_id}.json")
    with open(path, "w") as f:
        json.dump(doc, f, separators=(",", ":"))
    print(f"{a.name}: {x[-1] / 1000:.1f} km, {len(x)} points, elevation {z.min():.0f}-{z.max():.0f} m -> {path}")


if __name__ == "__main__":
    main()
