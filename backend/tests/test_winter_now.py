"""Round 3, part 3: the 'Winter now' grid on the landing page."""
import json
import urllib.request
from datetime import datetime, timezone

import pytest

from winter_safe import api, winter_now


def test_summarise_flags_fog_and_snow_by_the_stated_thresholds():
    t = ["2026-01-21T02:00", "2026-01-21T03:00"]
    doc = [{"hourly": {"time": t, "visibility": [5000, 400], "snowfall": [0, 0], "temperature_2m": [9, 8]}},
           {"hourly": {"time": t, "visibility": [20000, 20000], "snowfall": [0.0, 0.3], "temperature_2m": [-4, -5]}},
           {"hourly": {"time": t, "visibility": [None, None], "snowfall": [None, None], "temperature_2m": [None, None]}}]
    out = winter_now.summarise(doc, datetime(2026, 1, 21, 3, 0, tzinfo=timezone.utc))
    fog, snow, missing = out["cells"]
    assert fog["fog"] and not fog["snow"]
    assert snow["snow"] and not snow["fog"]
    assert not missing["fog"] and not missing["snow"]          # missing data is never drawn as a hazard
    assert out["thresholds"]["label"] == "judgement, not measured"
    assert "not observations" in out["source"]


@pytest.fixture
def no_network(monkeypatch):
    def boom(*a, **k):
        raise AssertionError("network used in demo mode")
    monkeypatch.setattr(urllib.request, "urlopen", boom)


def test_demo_winter_now_uses_only_the_shipped_archive(no_network):
    r = api.handler({"routeKey": "GET /winter-now", "queryStringParameters": {"demo": "1"}})
    body = json.loads(r["body"])
    assert r["statusCode"] == 200
    assert body["counts"]["cells"] == len(winter_now.LATS) * len(winter_now.LONS)
    assert body["counts"]["fog"] > 0 and body["counts"]["snow"] > 0
    assert {g["trip"] for g in body["regions"]} == {"lko-bus-3", "shimla-theog-day", "gurez-move-g9"}
