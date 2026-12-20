"""Round 3, part 4: more scenarios, ways to go (Winter Risk Index) and the fleet view."""
import json
import os

os.environ["AI_DISABLED"] = "1"

from winter_safe import api, decisions, ways  # noqa: E402


def call(route, path=None, q=None):
    r = api.handler({"routeKey": route, "pathParameters": path or {}, "queryStringParameters": q or {}})
    return r["statusCode"], json.loads(r["body"])


def test_index_is_bounded_and_ordered_by_mode():
    assert ways.index(0.0, "car") == 0
    assert ways.index(1.0, "two_wheeler") < 100              # never reaches the top: no ties at the cap
    for e in (0.2, 0.5, 0.8, 1.0):                           # a two-wheeler is never scored at or below a car
        assert ways.index(e, "two_wheeler") > ways.index(e, "car")
        assert ways.index(e, "two_wheeler", ways.TWO_WHEELER_DARK_ADDON) > ways.index(e, "two_wheeler")
    e = 0.5
    assert ways.index(e, "train") < ways.index(e, "bus") < ways.index(e, "car") < ways.index(e, "two_wheeler")
    assert ways.index(0.5, "car", ways.TWO_WHEELER_DARK_ADDON) > ways.index(0.5, "car")


def test_every_listed_train_has_a_source_and_buses_say_unverified():
    tt = ways.timetable()
    assert tt["checked"]
    for tid, row in tt["trips"].items():
        api.trip(tid)                                       # every listed trip exists
        for s in row.get("train", []):
            assert s["source"] and s["verified"] is True
        if "bus" in row:
            assert row["bus"]["verified"] is False and row["bus"]["note"]


def test_ways_for_delhi_agra_label_judgement_and_never_say_safe():
    code, d = call("GET /trips/{id}/ways", {"id": "delhi-agra-dawn"}, {"demo": "1", "t": "2025-12-29T06:00:00+05:30"})
    assert code == 200
    assert d["judgement"]["label"] == "judgement, not measured"
    modes = [o["mode"] for o in d["options"]]
    assert set(modes) == {"car", "bus", "train"}            # two-wheeler deliberately not listed here
    assert [o["index"] for o in d["options"]] == sorted(o["index"] for o in d["options"])
    bus = next(o for o in d["options"] if o["mode"] == "bus")
    assert bus["times_verified"] is False
    text = json.dumps(d).lower()
    for word in decisions.BANNED:
        assert word not in text


def test_delhi_agra_fog_confidence_is_capped_low_far_from_the_airport():
    code, p = call("GET /trips/{id}/plan", {"id": "delhi-agra-dawn"}, {"demo": "1"})
    assert code == 200
    assert p["trip"]["station_km"] > decisions.FOG_NEAR_KM
    assert p["card"]["confidence"] == "low"
    assert any("lighting is unknown" in f for f in p["card"]["facts"])


def test_fleet_lists_both_lucknow_routes():
    code, d = call("GET /fleet", q={"site": "lko-demo-school", "demo": "1"})
    assert code == 200
    assert [t["id"] for t in d["trips"]] == ["lko-bus-3", "lko-bus-5"]
    assert all(t["headline"] for t in d["trips"])


def test_manali_trip_has_a_cited_history_and_a_real_road():
    t = api.trip("manali-atal-day")
    assert t["history"]["url"].startswith("https://www.tribuneindia.com/")
    code, p = call("GET /trips/{id}/plan", {"id": "manali-atal-day"}, {"demo": "1"})
    assert code == 200 and p["trip"]["history"]["source"]
    assert len(p["route"]) > 90 and p["route"][-1][2] > 18   # 200 m stretches over 18.5 km of OSM road


# ---- found in the 19 Dec walkthrough of the site

def test_every_trip_endpoint_works_for_every_trip():
    for t in api._json("trips.json")["trips"]:
        p = {"id": t["id"]}
        for route in ("GET /trips/{id}/plan", "GET /trips/{id}/playback", "GET /trips/{id}/ways"):
            code, d = call(route, p, {"demo": "1"})
            assert code == 200, (t["id"], route, d)
        assert api._travel_minutes(t) > 0
        assert len(api._trip_points(t)) >= 2


def test_every_trip_has_hospitals_within_60_km():
    from winter_safe import geo
    fac = api._json("facilities.json")["facilities"]
    for t in api._json("trips.json")["trips"]:
        pts = api._trip_points(t)
        for p in (pts[0], pts[len(pts) // 2], pts[-1]):
            assert any(geo.haversine_m(p[0], p[1], f["lat"], f["lon"]) <= 60_000 for f in fac), t["id"]


def test_expressway_line_follows_the_road_and_stops_at_kuberpur():
    from winter_safe import geo
    pts = api._road_features("yamuna-expressway")["route"]
    steps = [geo.haversine_m(*a, *b) for a, b in zip(pts, pts[1:])]
    assert max(steps) < 2500                                    # no jumps
    assert 155 < sum(steps) / 1000 < 175                        # the expressway is about 165 km
    assert geo.haversine_m(*pts[-1], 27.2230, 78.1309) < 3000   # ends at Kuberpur, not on the Agra ring road


def test_trip_start_points_get_no_school_outlook_card():
    s = api.site("del-agra-start")
    assert not s.get("routes")      # evening_job only writes school outlook cards for sites with bus routes


def test_every_trip_lists_real_places_along_its_route():
    from winter_safe import geo
    along = api._json("landmarks.json")["trips"]
    for t in api._json("trips.json")["trips"]:
        rows = along[t["id"]]
        assert len(rows) >= 3, t["id"]
        assert [r["km"] for r in rows] == sorted(r["km"] for r in rows)
        pts = api._trip_points(t)
        for r in rows:            # each place was sampled on the route itself
            assert min(geo.haversine_m(r["lat"], r["lon"], p[0], p[1]) for p in pts) < 300
    names = [r["name"] for r in along["shimla-theog-day"]]
    assert names[0] == "Dhalli" and "Kufri" in names and names[-1] == "Theog"


def test_not_covered_hour_gets_no_index():
    import json as _j
    from winter_safe import api as _api
    r = _api.handler({"routeKey": "GET /trips/{id}/ways", "pathParameters": {"id": "delhi-agra-dawn"},
                      "queryStringParameters": {"demo": "1", "t": "2025-12-29T14:00:00+05:30"}})
    d = _j.loads(r["body"])
    assert d["coverage"] == "not_covered"
    assert all(o["index"] is None for o in d["options"] if o["mode"] != "train")
