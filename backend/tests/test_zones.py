"""Round 3, part 1: zones along the road and the journey playback."""
import json
import os
from datetime import datetime, timedelta, timezone

import numpy as np

os.environ.setdefault("WX_FIXTURE", os.path.join(os.path.dirname(__file__), "fixtures", "shimla_openmeteo.json"))
os.environ["AI_DISABLED"] = "1"

from winter_safe import api, zones  # noqa: E402

IST = timezone(timedelta(hours=5, minutes=30))


def test_bend_radius_of_a_circle_and_a_straight_line():
    # points every ~50 m on a 40 m radius circle near Shimla, and on a straight line
    lat0, lon0, R = 31.1, 77.2, 40.0
    a = np.linspace(0, 1.2, 8)
    k = 111320.0
    lat = lat0 + R * np.sin(a) / k
    lon = lon0 + R * np.cos(a) / (k * np.cos(np.radians(lat0)))
    r = zones.bend_radius(lat, lon)
    assert np.all(np.abs(r[1:-1] - R) < 1.0)
    straight = zones.bend_radius(np.linspace(31.1, 31.2, 6), np.full(6, 77.2))
    assert np.all(np.isinf(straight))


def test_grade_is_smoothed_over_about_200_m():
    dist = np.arange(0, 500, 50.0)
    z = dist * 0.08                                   # a steady 8% climb
    assert np.allclose(zones.grade(z, dist), 0.08)


def test_thresholds_are_labelled_judgement():
    assert zones.JUDGEMENT["label"] == "judgement, not measured"
    assert zones.JUDGEMENT["sharp_bend_m"] == 50 and zones.JUDGEMENT["steep_grade_pct"] == 7


def test_stretch_zones_rules():
    geo = [{"zones": ["sharp_bend"], "radius_m": 40, "grade_pct": 3}]
    cold = {"km": 1.0, "level": "high", "surface_c": -1.0, "sunlit": False}
    z = zones.stretch_zones(cold, geo, water_wet=True)
    assert {"danger", "skid", "shaded_cold", "sharp_bend"} <= set(z) and "slow" not in z   # danger wins over slow
    dry = zones.stretch_zones(cold | {"level": "caution"}, geo, water_wet=False)
    assert "skid" not in dry and "slow" in dry                  # no water: no skid zone
    warm = zones.stretch_zones({"km": 1.0, "level": "none", "surface_c": 9.0, "sunlit": True}, [], False)
    assert warm == []


def test_caption_uses_only_the_stretch_numbers():
    geo = [{"zones": ["sharp_bend"], "radius_m": 42, "grade_pct": 3}]
    seg = {"km": 12.4, "level": "caution", "surface_c": -1.0, "sunlit": False}
    z = zones.stretch_zones(seg, geo, False)
    c = zones.caption(seg, z, geo)
    assert c.startswith("km 12.4: sharp bend (radius about 42 m)") and "-1 °C" in c and "slow to 20" in c
    assert "safe" not in c.lower()


def _playback(depart, **q):
    os.environ.pop("WX_FIXTURE", None)
    try:
        api._PLANS.clear()
        r = api.handler({"routeKey": "GET /trips/{id}/playback", "pathParameters": {"id": "shimla-theog-day"},
                         "queryStringParameters": {"demo": "1", "depart": depart, **q}})
        return r["statusCode"], json.loads(r["body"])
    finally:
        os.environ["WX_FIXTURE"] = os.path.join(os.path.dirname(__file__), "fixtures", "shimla_openmeteo.json")
        api._PLANS.clear()


def test_playback_on_the_24_jan_replay():
    code, early = _playback("2026-01-24T07:00:00+05:30")
    assert code == 200 and len(early["stretches"]) == 109
    assert sum("danger" in s["zones"] for s in early["stretches"]) == 109      # the fixed replay number
    code, noon = _playback("2026-01-24T12:30:00+05:30")
    assert sum("danger" in s["zones"] for s in noon["stretches"]) == 0
    times = [s["arrive"] for s in noon["stretches"]]
    assert times == sorted(times) and all(len(s["path"]) >= 2 for s in noon["stretches"])


def test_playback_way_back_starts_after_the_stay():
    code, back = _playback("2026-01-24T12:30:00+05:30", leg="return")
    assert code == 200 and back["leg"] == "return" and back["depart"] > "2026-01-24T14:00"


def test_coldest_stretches_are_marked_even_when_all_are_danger():
    r = api.handler({"routeKey": "GET /trips/{id}/playback", "pathParameters": {"id": "shimla-theog-day"},
                     "queryStringParameters": {"demo": "1", "depart": "2026-01-24T07:00:00+05:30"}})
    st = json.loads(r["body"])["stretches"]
    cold = [s for s in st if "coldest" in s["zones"]]
    assert 10 <= len(cold) <= 20
    worst = max(s["surface_c"] for s in cold)
    others = [s["surface_c"] for s in st if "coldest" not in s["zones"] and s["surface_c"] is not None]
    assert all(o >= worst for o in others)          # the flagged ones really are the coldest
