"""Build data/facilities.json: public hospitals near the demo trips, from OpenStreetMap (Overpass API).

    python scripts/build_facilities.py

Only names, types and coordinates that OpenStreetMap contributors published (ODbL). No phone numbers are
stored: the SOS screen always sends people to 112 / 108 first.
"""
import json
import time
import os
import urllib.parse
import urllib.request
from datetime import date

AREAS = {  # south, west, north, east
    "lucknow": (26.78, 80.88, 26.95, 81.08),
    "shimla-theog": (31.05, 77.12, 31.20, 77.40),
    "gurez-bandipora": (34.35, 74.55, 34.72, 74.95),
    "manali-atal": (32.18, 77.10, 32.40, 77.25),
    "yamuna-expressway": (27.10, 77.40, 28.62, 78.20),
}
OUT = os.path.join(os.path.dirname(__file__), "..", "data", "facilities.json")


def fetch(bbox):
    s, w, n, e = bbox
    q = f"""[out:json][timeout:60];
(nwr["amenity"="hospital"]({s},{w},{n},{e}); nwr["healthcare"="hospital"]({s},{w},{n},{e});
 nwr["amenity"="clinic"]["name"~"(PHC|CHC|Primary Health|Community Health|Sub District|District)",i]({s},{w},{n},{e}););
out center tags;"""
    last = None
    for url in ("https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter",
                "https://overpass.private.coffee/api/interpreter"):
        req = urllib.request.Request(url, data=urllib.parse.urlencode({"data": q}).encode(),
                                     headers={"User-Agent": "winter-safe-hackathon/0.1"})
        try:
            with urllib.request.urlopen(req, timeout=90) as r:
                return json.loads(r.read())["elements"]
        except Exception as e:  # public Overpass mirrors are often busy; try the next one
            last = e
            time.sleep(3)
    return nominatim(bbox, last)


def nominatim(bbox, why):
    """Fallback when every Overpass mirror is down: OSM's Nominatim search for hospitals in the box."""
    print(f"  Overpass unavailable ({why}); using Nominatim")
    s, w, n, e = bbox
    out = []
    for term in ("hospital", "health centre"):
        q = urllib.parse.urlencode({"q": term, "viewbox": f"{w},{n},{e},{s}", "bounded": 1, "format": "jsonv2",
                                    "limit": 40, "extratags": 1})
        req = urllib.request.Request(f"https://nominatim.openstreetmap.org/search?{q}",
                                     headers={"User-Agent": "winter-safe-hackathon/0.1"})
        with urllib.request.urlopen(req, timeout=60) as r:
            for x in json.loads(r.read()):
                if x.get("category") not in ("amenity", "healthcare") or x.get("type") not in ("hospital", "clinic"):
                    continue
                out.append({"type": x["osm_type"], "id": x["osm_id"], "lat": float(x["lat"]), "lon": float(x["lon"]),
                            "tags": {"name": x.get("name"), "amenity": x["type"],
                                     "emergency": (x.get("extratags") or {}).get("emergency")}})
        time.sleep(1.5)  # Nominatim usage policy: at most one request per second
    return out


def main():
    rows, seen = [], set()
    for area, bbox in AREAS.items():
        for el in fetch(bbox):
            tags = el.get("tags", {})
            name = tags.get("name:en") or tags.get("name")
            lat = el.get("lat") or el.get("center", {}).get("lat")
            lon = el.get("lon") or el.get("center", {}).get("lon")
            if not name or lat is None or (name, round(lat, 3)) in seen:
                continue
            seen.add((name, round(lat, 3)))
            rows.append({"id": f"osm-{el['type'][0]}{el['id']}", "area": area, "name": name,
                         "kind": tags.get("amenity") or tags.get("healthcare"),
                         "emergency": tags.get("emergency"), "lat": round(lat, 5), "lon": round(lon, 5)})
    doc = {"_note": "Public facilities from OpenStreetMap contributors (ODbL), via the Overpass API. "
                    "Names and positions only; check locally before relying on them.",
           "retrieved": date.today().isoformat(), "facilities": rows}
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(doc, f, ensure_ascii=False, indent=1)
    for a in AREAS:
        print(a, sum(1 for r in rows if r["area"] == a))


if __name__ == "__main__":
    main()
