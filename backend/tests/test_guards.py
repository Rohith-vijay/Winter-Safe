"""Cost and isolation guards: the Bedrock daily cap, and demo vs live hazard reports."""
import json
import os

os.environ.setdefault("WX_FIXTURE", os.path.join(os.path.dirname(__file__), "fixtures", "shimla_openmeteo.json"))

from winter_safe import api, explain, store  # noqa: E402

CARD = {"id": "c1", "action": "warn", "headline": "Fog likely before 07:45", "facts": ["Chance 57%."], "limits": "x"}


def call(route, path=None, query=None, body=None):
    r = api.handler({"routeKey": route, "pathParameters": path or {}, "queryStringParameters": query or {},
                     "body": json.dumps(body) if body is not None else None})
    return r["statusCode"], json.loads(r["body"])


def test_bedrock_daily_cap_falls_back_to_template(monkeypatch):
    calls = []
    monkeypatch.delenv("AI_DISABLED", raising=False)
    monkeypatch.setattr(api, "BEDROCK_DAILY_CAP", 2)
    monkeypatch.setattr(explain, "explain", lambda card, a, l: calls.append(1) or {"message": "ai", "source": "bedrock"})
    for k in list(store._MEM):
        if k[0] == "usage#bedrock":
            del store._MEM[k]
    out = [api._word(CARD, "parents", "en") for _ in range(4)]
    assert len(calls) == 2                                    # only 2 Bedrock calls today
    assert [o["source"] for o in out] == ["bedrock", "bedrock", "template", "template"]
    assert out[-1]["ai_capped"] is True


def test_demo_trips_ignore_live_reports_and_vice_versa():
    at = "2025-11-03T05:40:00+05:30"  # a day no other test uses
    p = {"lat": 26.8660, "lon": 80.9830, "kind": "fog", "trip_id": "lko-bus-3", "at": at}
    code, live = call("POST /reports", body=p)                       # made outside the demo
    assert code == 200
    code, seen = call("GET /reports", query={"trip_id": "lko-bus-3", "at": at, "demo": "1"})
    assert code == 200 and live["report"]["id"] not in [r["id"] for r in seen]
    code, demo = call("POST /reports", body=p | {"demo": True})       # made in the demo
    assert code == 200 and demo["report"]["state"] == "unconfirmed"  # the live report did not confirm it
    code, seen_live = call("GET /reports", query={"trip_id": "lko-bus-3", "at": at})
    assert demo["report"]["id"] not in [r["id"] for r in seen_live]
    for k in [k for k in store._MEM if k[0] in ("reports", "reports#demo") and k[1].startswith("2025-11-03")]:
        del store._MEM[k]  # leave no reports behind for other tests
