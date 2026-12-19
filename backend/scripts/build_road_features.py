"""Road features from OpenStreetMap for a named road: type, divided carriageway, lanes and lighting.

Only what OSM says. A way with no `lit` tag counts as UNKNOWN lighting, never as unlit or lit.
Usage: python scripts/build_road_features.py yamuna-expressway "Yamuna Expressway" overpass.json
(overpass.json from: way["highway"~"motorway|trunk"]["name"~"Yamuna Expressway",i]; out tags geom;)
"""
import json
import math
import os
import sys
from datetime import date


def hav(a, b):
    la1, lo1, la2, lo2 = map(math.radians, (a[0], a[1], b[0], b[1]))
    h = math.sin((la2 - la1) / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin((lo2 - lo1) / 2) ** 2
    return 2 * 6371000 * math.asin(math.sqrt(h))


def main(road_id, name, path):
    ways = [w for w in json.load(open(path, encoding="utf-8"))["elements"] if w["tags"].get("highway") == "motorway"]
    tot, lit, divided, lanes = 0.0, {"yes": 0.0, "no": 0.0, "unknown": 0.0}, 0.0, {}
    south = []
    for w in ways:
        g = [(p["lat"], p["lon"]) for p in w["geometry"]]
        L = sum(hav(a, b) for a, b in zip(g, g[1:]))
        tot += L
        lt = w["tags"].get("lit")
        lit["yes" if lt == "yes" else "no" if lt == "no" else "unknown"] += L
        if w["tags"].get("oneway") == "yes":
            divided += L
        lanes[w["tags"].get("lanes", "unknown")] = lanes.get(w["tags"].get("lanes", "unknown"), 0) + L
        if w["tags"].get("oneway") == "yes" and g[0][0] > g[-1][0]:      # the southbound carriageway
            south.append(g)
    # Order the southbound pieces along the road (north-west to south-east) and thin to about 1 point per km.
    start = (28.45, 77.50)
    south.sort(key=lambda g: hav(start, g[0]))
    line, last = [], None
    for g in south:
        for p in g:
            if last is None or hav(last, p) > 1000:
                line.append([round(p[0], 5), round(p[1], 5)]); last = p
    km = lambda x: round(x / 2000, 1)      # both carriageways are mapped: halve for road length
    out = {
        "id": road_id, "name": name, "source": "OpenStreetMap contributors (ODbL), via Overpass API",
        "retrieved": date.today().isoformat(), "route": line,
        "road_km": km(tot), "divided_share": round(divided / tot, 3),
        "lanes_km": {k: km(v) for k, v in sorted(lanes.items())},
        "lit_km": {k: km(v) for k, v in lit.items()},
        "lit_unknown_share": round(lit["unknown"] / tot, 3),
        "note": "Lighting comes only from OSM 'lit' tags. Untagged road is shown as unknown, not as unlit.",
    }
    dst = os.path.join(os.path.dirname(__file__), "..", "data", "road_features", f"{road_id}.json")
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    json.dump(out, open(dst, "w", encoding="utf-8"), indent=1)
    print({k: v for k, v in out.items() if k != "route"}, len(line), "points")


if __name__ == "__main__":
    main(*sys.argv[1:4])
