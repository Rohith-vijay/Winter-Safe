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
    assert ways.index(1.0, "two_wheeler") == 100            # capped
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
