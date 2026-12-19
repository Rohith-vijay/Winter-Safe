"""The ?demo=1 story must run on bundled archives only: no live weather or airport API calls."""
import json
import urllib.request

import pytest

from winter_safe import api, store


def call(route, path=None, query=None, body=None):
    r = api.handler({"routeKey": route, "pathParameters": path or {}, "queryStringParameters": query or {},
                     "body": json.dumps(body) if body is not None else None})
    return r["statusCode"], json.loads(r["body"])


@pytest.fixture
def no_network(monkeypatch):
    def refuse(*a, **k):
        raise AssertionError("demo mode tried to call the network")
    monkeypatch.setattr(urllib.request, "urlopen", refuse)
    monkeypatch.delenv("WX_FIXTURE", raising=False)  # prove the real bundled archives are used, not a test fixture
    api._PLANS.clear()


@pytest.mark.parametrize("trip,phase", [("lko-bus-3", None), ("lko-bus-3", "recheck"),
                                        ("shimla-theog-day", None), ("gurez-move-g9", None)])
def test_demo_plans_need_no_network(no_network, trip, phase):
    q = {"demo": "1", **({"phase": phase} if phase else {})}
    code, plan = call("GET /trips/{id}/plan", {"id": trip}, q)
    assert code == 200, plan
    assert plan["mode"] == "demo" and plan["wx_fetched_at"] is None


def test_demo_sos_needs_no_network(no_network):
    code, _ = call("GET /trips/{id}/plan", {"id": "shimla-theog-day"}, {"demo": "1"})
    assert code == 200
    code, s = call("POST /sos", body={"lat": 31.11, "lon": 77.25, "kind": "skid", "trip_id": "shimla-theog-day",
                                      "at": "2026-01-24T12:30:00+05:30", "demo": True})
    assert code == 200 and s["reachable_hospitals"], s


def test_missing_archive_in_demo_is_a_clear_error(no_network):
    # A replay day with no bundled archive must fail loudly (503), not fall back to a live API.
    code, body = call("GET /trips/{id}/plan", {"id": "shimla-theog-day"}, {"demo": "1", "at": "2025-02-03T07:00"})
    assert code == 503 and "archived data only" in body["error"]


def test_live_forecast_is_shared_and_survives_rate_limits(monkeypatch):
    calls = []
    def fetch():
        calls.append(1)
        return {"n": len(calls)}
    pk = "wx#test-shared"
    store.put(pk, "latest", {"doc": json.dumps({"n": 0}), "fetched": 0, "expires_at": 9999999999})
    doc, _ = api._shared_fetch(pk, fetch, 3600, 6 * 3600)        # stale copy: fetch once
    assert doc == {"n": 1} and len(calls) == 1
    doc, _ = api._shared_fetch(pk, fetch, 3600, 6 * 3600)        # fresh: no second fetch
    assert doc == {"n": 1} and len(calls) == 1
    def rate_limited():
        raise OSError("HTTP Error 429: Too Many Requests")
    store.put(pk, "latest", {"doc": json.dumps({"n": 7}), "fetched": 0, "expires_at": 9999999999})
    doc, _ = api._shared_fetch(pk, rate_limited, 3600, 6 * 3600)  # refused: last copy is served
    assert doc == {"n": 7}


def test_fog_replay_inside_training_data_is_labelled(no_network):
    code, plan = call("GET /trips/{id}/plan", {"id": "lko-bus-3"}, {"demo": "1"})
    assert code == 200 and plan["seen_in_training"] is True
    code, plan = call("GET /trips/{id}/plan", {"id": "shimla-theog-day"}, {"demo": "1"})
    assert code == 200 and plan["seen_in_training"] is False   # only the fog model has training data
