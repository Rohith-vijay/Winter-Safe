"""Places along each demo trip: the village, town or locality the route passes through, with its km.

From OpenStreetMap via Nominatim reverse geocoding (at most one request per second, per its usage policy),
sampled along the route; repeated names are kept once, at the km where the route first enters them.

    python scripts/build_landmarks.py
"""
import json
import os
import sys
import time
import urllib.parse
import urllib.request

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from winter_safe import api, geo  # noqa: E402

OUT = os.path.join(os.path.dirname(__file__), "..", "data", "landmarks.json")
CACHE = os.path.join(os.path.dirname(__file__), "..", ".cache", "nominatim")
KINDS = ("village", "town", "city", "hamlet", "suburb", "neighbourhood", "city_district", "municipality")
CITY_KINDS = ("neighbourhood", "suburb", "city_district", "village", "town", "city")   # inside a city, name the area


def reverse(lat, lon):
    os.makedirs(CACHE, exist_ok=True)
    path = os.path.join(CACHE, f"{lat:.4f}_{lon:.4f}.json")
    if os.path.exists(path):
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    q = urllib.parse.urlencode({"lat": f"{lat:.5f}", "lon": f"{lon:.5f}", "zoom": 14, "format": "jsonv2",
                                "addressdetails": 1, "accept-language": "en"})
    req = urllib.request.Request(f"https://nominatim.openstreetmap.org/reverse?{q}",
                                 headers={"User-Agent": "winter-safe-hackathon/0.1"})
    with urllib.request.urlopen(req, timeout=60) as r:
        d = json.loads(r.read())
    with open(path, "w", encoding="utf-8") as f:
        json.dump(d, f, ensure_ascii=False)
    time.sleep(1.1)
    return d


def samples(pts, every_km):
    km, out, nxt = 0.0, [], 0.0
    for i, (a, b) in enumerate(zip(pts, pts[1:])):
        if km >= nxt:
            out.append((km, a)); nxt += every_km
        km += geo.haversine_m(a[0], a[1], b[0], b[1]) / 1000
    out.append((km, pts[-1]))
    return out


def places_for(trip):
    pts = api._trip_points(trip)
    total = sum(geo.haversine_m(a[0], a[1], b[0], b[1]) for a, b in zip(pts, pts[1:])) / 1000
    every = 1.0 if total < 25 else 2.5 if total < 60 else 5.0
    rows, seen = [], set()
    for km, (lat, lon) in samples(pts, every):
        d = reverse(lat, lon)
        a = d.get("address", {})
        kind = next((k for k in (CITY_KINDS if trip["type"] == "school_bus" else KINDS) if a.get(k)), None)
        if not kind:
            continue
        name = a[kind]
        if name.lower() in seen:
            continue
        seen.add(name.lower())
        rows.append({"name": name, "kind": kind, "km": round(km, 1), "lat": round(lat, 5), "lon": round(lon, 5),
                     "district": a.get("state_district") or a.get("county")})
    return rows


def main():
    out = {"_note": "Places the route passes through, from OpenStreetMap contributors (ODbL) via Nominatim reverse "
                    "geocoding of points sampled along the route. km is where the route first enters the place.",
           "trips": {}}
    for t in api._json("trips.json")["trips"]:
        rows = places_for(t)
        out["trips"][t["id"]] = rows
        print(t["id"], len(rows), " > ".join(f"{r['name']} ({r['km']})" for r in rows))
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, indent=1)


if __name__ == "__main__":
    main()
