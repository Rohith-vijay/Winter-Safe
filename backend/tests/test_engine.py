import base64
import io
import json
import os
from datetime import date, datetime, timedelta, timezone

import numpy as np
import pytest

from winter_safe import decisions, explain, ice, snow, visibility
from winter_safe.sun import sky_view_factor, sun_position, sunlit
from winter_safe.weather import parse_open_meteo

HERE = os.path.dirname(__file__)
IST = timezone(timedelta(hours=5, minutes=30))
FIX = os.path.join(HERE, "fixtures", "shimla_openmeteo.json")


@pytest.fixture
def wx():
    with open(FIX) as f:
        return parse_open_meteo(json.load(f))


def test_sun_position_noon_shimla():
    # Solar noon in Shimla is about 12:20 IST; in mid-December the sun is ~35 deg high, due south.
    az, el = sun_position(datetime(2026, 12, 17, 12, 20, tzinfo=IST), 31.1, 77.2)
    assert 170 < az < 190
    assert 33 < el < 37


def test_sunlit_and_svf():
    hz = np.array([[0.0] * 36, [60.0] * 36])
    lit = sunlit(hz, 180, 30)
    assert lit.tolist() == [True, False]
    svf = sky_view_factor(hz)
    assert svf[0] == pytest.approx(1.0) and svf[1] == pytest.approx(0.25)


def test_road_shade_rises_late_afternoon():
    road = ice.Road.load("dhalli-theog")
    share = []
    for hh in (12, 16):
        az, el = sun_position(datetime(2026, 12, 17, hh, tzinfo=IST), 31.11, 77.27)
        share.append(1 - sunlit(road.horizon, az, el).mean())
    assert share[1] > share[0] + 0.2


def test_journey_and_plan(wx):
    road = ice.Road.load("dhalli-theog")
    day = wx.time[60].astimezone(IST).date()
    start = datetime.combine(day, datetime.min.time(), IST).replace(hour=7)
    j = ice.journey(road, wx, start.replace(hour=10))
    assert len(j["segments"]) >= 100
    assert all(s["level"] in ("high", "caution", "none") for s in j["segments"])
    plan = ice.best_departure(road, wx, start, start.replace(hour=17), step_min=60)
    card = decisions.mountain(road.name, plan, j)
    assert card["needs_approval"] and card["profile"] == "mountain_drive"


def test_colder_inputs_raise_caution(wx):
    road = ice.Road.load("dhalli-theog")
    day = wx.time[60].astimezone(IST).date()
    t = datetime.combine(day, datetime.min.time(), IST).replace(hour=16)
    cold = parse_open_meteo(json.load(open(FIX)))
    cold.data["temperature_2m"] = cold.data["temperature_2m"] - 10
    cold.data["precipitation"] = cold.data["precipitation"] + 0.5
    warm_high = ice.journey(road, wx, t)["counts"]["high"]
    cold_high = ice.journey(road, cold, t)["counts"]["high"]
    assert cold_high >= warm_high and cold_high > 0


def _scene(V, rng, boards_at=(10, 20, 35, 50, 75)):
    img = np.full((300, 1000), 200.0)
    boxes = []
    for i, d in enumerate(boards_at):
        x = 60 + i * 180
        c = 0.8 * np.exp(-visibility.K * d / V) if V else 0.8
        img[100:200, x:x + 60] = 200 * (1 - c)
        boxes.append({"distance_m": d, "box": (x, 100, x + 60, 200), "background": (x + 70, 100, x + 130, 200)})
    return img + rng.normal(0, 4, img.shape), boxes


def test_visibility_estimate_recovers_truth():
    rng = np.random.default_rng(1)
    clear, boxes = _scene(None, rng)
    boards = visibility.calibrate(clear, boxes)
    for V in (30, 80, 200):
        r = visibility.estimate(_scene(V, rng)[0], boards)
        assert r["range_m"][0] <= V <= r["range_m"][1]


def test_morning_card_holds_below_limit():
    site = {"name": "Test school", "limit_m": 100}
    reading = {"visibility_m": 60, "range_m": [50, 70], "below_m": None}
    clearing = {"limit_m": 100, "mornings": 120, "cleared_by_min": {"30": 0.2, "60": 0.55, "90": 0.7}}
    card = decisions.school_morning(site, reading, clearing, datetime.now(IST))
    assert card["action"] == "hold" and "60 minutes" in " ".join(card["facts"])
    up = decisions.school_morning(site, {"visibility_m": 400, "range_m": [350, 450], "below_m": None}, clearing,
                                  datetime.now(IST))
    assert up["action"] == "release"
    near = decisions.school_morning(site, {"visibility_m": 110, "range_m": [90, 130], "below_m": None}, clearing,
                                    datetime.now(IST))
    assert near["action"] == "recheck"


def test_banned_wording_is_rejected():
    with pytest.raises(AssertionError):
        decisions._card("x", "y", "Roads are safe", [], "low", "", {})


def test_ai_validator_blocks_invented_numbers_and_reassurance():
    card = {"headline": "Hold buses; fog is below your 100 m limit", "facts": ["Measured 60 m."],
            "action": "hold", "limits": ""}
    assert explain.validate(card, {"reason": "Fog is 60 m, under 100 m.", "message": "Buses wait."}, "en")
    assert not explain.validate(card, {"reason": "Fog is 45 m.", "message": "Buses wait."}, "en")
    assert not explain.validate(card, {"reason": "Hold.", "message": "Roads will be safe soon."}, "en")


def test_ai_falls_back_without_bedrock():
    os.environ["AI_DISABLED"] = "1"
    card = decisions.school_evening({"name": "X", "limit_m": 100}, None)
    out = explain.explain(card)
    assert out["source"] == "template"
    del os.environ["AI_DISABLED"]


def test_snow_ranking_puts_trapped_high_risk_first(wx):
    road = snow.AccessRoad("r", "Test road", 34.5, 74.7, 3300, closure_cm=1.0)
    now = wx.time[48]
    wx.data["snowfall"][48:60] = 1.0  # force a closure inside the window
    o = snow.closure_outlook(road, wx, now)
    assert o["closure_day"]["expected"] is not None
    today = now.date()
    cases = [snow.Case("A", "v", "r", today + timedelta(days=60), today + timedelta(days=70), False, 5),
             snow.Case("B", "v", "r", today + timedelta(days=1), today + timedelta(days=14), True, 5),
             snow.Case("C", "v", "r", today + timedelta(days=1), today + timedelta(days=14), True, 5, "arrived")]
    ranked = snow.rank(cases, {"r": o}, today)
    assert ranked[0]["case"] == "B" and ranked[0]["urgency"] == "now"
    assert ranked[-1]["case"] == "C" and ranked[-1]["urgency"] == "done"
