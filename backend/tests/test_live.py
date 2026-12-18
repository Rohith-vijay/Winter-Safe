"""Live hazard reports, SOS and overdue checks. Offline; in-memory store; local timers instead of Scheduler."""
import json
import os
import time

HERE = os.path.dirname(__file__)
os.environ["WX_FIXTURE"] = os.path.join(HERE, "fixtures", "shimla_openmeteo.json")
os.environ["AI_DISABLED"] = "1"
for k in ("TABLE_NAME", "TOPIC_ARN", "SCHEDULER_ROLE_ARN", "OVERDUE_FUNCTION_ARN"):
    os.environ.pop(k, None)

from winter_safe import api, geo, store  # noqa: E402

DAWN = "2025-12-17T06:10:00+05:30"


def call(route, path=None, q=None, body=None):
    r = api.handler({"routeKey": route, "pathParameters": path, "queryStringParameters": q,
                     "body": json.dumps(body) if body is not None else None})
    return r["statusCode"], json.loads(r["body"])


def test_locate_along_polyline():
    pts = [[26.0, 80.0], [26.0, 80.1]]  # about 10 km east-west
    w = geo.locate(26.001, 80.05, pts)
    assert 100 < w["dist_m"] < 125 and 4.9 < w["km"] < 5.1


def test_report_on_route_holds_trip_and_second_report_confirms():
    code, r = call("POST /reports", body={"lat": 26.8661, "lon": 80.9841, "kind": "fog", "at": DAWN})
    assert code == 200 and r["report"]["state"] == "unconfirmed"
    assert [a["trip_id"] for a in r["affected"]] == ["lko-bus-3"]
    card = store.get(f"card#{r['affected'][0]['card_id']}", "card")
    assert card["action"] == "hold" and card["confidence"] == "low" and "unconfirmed" in card["headline"]
    code, r2 = call("POST /reports", body={"lat": 26.8665, "lon": 80.9850, "kind": "fog",
                                           "at": "2025-12-17T06:30:00+05:30"})
    assert r2["report"]["state"] == "confirmed"
    _, pins = call("GET /reports", q={"trip_id": "lko-bus-3", "at": "2025-12-17T06:40:00+05:30"})
    mine = [p for p in pins if p["id"] in (r["report"]["id"], r2["report"]["id"])]
    assert len(mine) == 2 and all(p["state"] == "confirmed" for p in mine)
    assert "expires_at" in r["report"]


def test_report_far_from_routes_and_bad_kind():
    code, r = call("POST /reports", body={"lat": 20.0, "lon": 75.0, "kind": "skid"})
    assert code == 200 and r["affected"] == []
    assert call("POST /reports", body={"lat": 20.0, "lon": 75.0, "kind": "rain"})[0] == 400
    assert call("POST /reports", body={"lat": 200, "lon": 75.0, "kind": "fog"})[0] == 400


def test_person_in_charge_confirms():
    _, r = call("POST /reports", body={"lat": 26.8601, "lon": 80.9711, "kind": "closure", "at": DAWN})
    code, c = call("POST /reports/{id}/confirm", {"id": r["report"]["id"]}, body={"by": "transport head", "at": DAWN})
    assert code == 200 and c["report"]["state"] == "confirmed" and c["report"]["confirmed_by"] == "transport head"
    assert call("POST /reports/{id}/confirm", {"id": "nope"}, body={})[0] == 404


def test_report_expires_after_two_hours():
    _, r = call("POST /reports", body={"lat": 26.85, "lon": 80.95, "kind": "fog", "at": DAWN})
    _, later = call("GET /reports", q={"at": "2025-12-17T08:20:00+05:30"})
    assert r["report"]["id"] not in [p["id"] for p in later]
    row = dict(r["report"], expires_at=int(time.time()) - 1)  # DynamoDB TTL lags: reads must still drop it
    store.put("reports", f"{row['created']}#{row['id']}", row)
    _, now = call("GET /reports", q={"at": DAWN})
    assert row["id"] not in [p["id"] for p in now]


def test_sos_calls_first_and_message_has_only_facts():
    code, s = call("POST /sos", body={"lat": 26.866, "lon": 80.984, "kind": "fog", "trip_id": "lko-bus-3", "at": DAWN})
    assert code == 200 and s["dial"] == "112"
    assert "26.86600" in s["message"]["en"] and "112" in s["message"]["hi"]
    assert s["reachable_hospitals"] and all("straight_km" in h and "road_state" in h for h in s["reachable_hospitals"])
    code, s = call("POST /sos", body={"lat": 34.64, "lon": 74.76, "kind": "labour", "trip_id": "gurez-move-g9",
                                      "at": "2026-01-21T09:00:00+05:30"})
    assert code == 200 and s["dial"] == "108"
    assert call("POST /sos", body={"lat": 26.8, "lon": 80.9, "kind": "party"})[0] == 400


def test_overdue_check_fires_unless_arrived():
    code, j = call("POST /trips/{id}/start", {"id": "lko-bus-3"}, body={"lat": 26.88, "lon": 81.02,
                                                                        "check_in_minutes": 0.01})
    assert code == 200 and j["status"] == "started" and j["schedule"] == "local-timer"
    for _ in range(50):
        time.sleep(0.1)
        _, j2 = call("GET /trips/{id}/journey", {"id": "lko-bus-3"})
        if j2["status"] == "overdue":
            break
    assert j2["status"] == "overdue"
    card = store.get(f"card#{j2['card_id']}", "card")
    assert card["action"] == "overdue" and "26.88000" in card["facts"][1]
    call("POST /trips/{id}/start", {"id": "lko-bus-3"}, body={"check_in_minutes": 0.02})
    code, a = call("POST /trips/{id}/arrived", {"id": "lko-bus-3"})
    assert code == 200 and a["status"] == "arrived"
    time.sleep(2)
    assert call("GET /trips/{id}/journey", {"id": "lko-bus-3"})[1]["status"] == "arrived"
