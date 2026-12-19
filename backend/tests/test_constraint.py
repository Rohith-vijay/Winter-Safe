"""Round 2, step 1: plan inside the trip's own window, score the whole journey, never call the least bad option good."""
import json
import os
from datetime import datetime, timedelta, timezone

os.environ.setdefault("WX_FIXTURE", os.path.join(os.path.dirname(__file__), "fixtures", "shimla_openmeteo.json"))
os.environ["AI_DISABLED"] = "1"

from winter_safe import api, plan  # noqa: E402

IST = timezone(timedelta(hours=5, minutes=30))
T0 = datetime(2026, 1, 10, 4, tzinfo=IST)


def hrs(levels, reason="fog"):
    """Synthetic hourly rows from a level string like 'AACGG' (A avoid, C caution, G go)."""
    lv = {"A": "avoid", "C": "caution", "G": "go"}
    sc = {"A": 0.6, "C": 0.2, "G": 0.0}
    out = []
    for k, ch in enumerate(levels):
        d = T0 + timedelta(hours=k)
        out.append({"t": d.isoformat(), "arrive": (d + timedelta(minutes=40)).isoformat(), "level": lv[ch],
                    "score": sc[ch], "reasons": [{"code": reason, "level": lv[ch], "score": sc[ch], "text": "x"}]})
    return out


def window_of(first, last):
    return lambda h: first <= (datetime.fromisoformat(h["t"]) - T0).total_seconds() / 3600 <= last


def test_hours_outside_the_window_are_never_recommended():
    hours = hrs("AAAGGGG")                       # 04:00-06:00 foggy, clear from 07:00
    out = plan.constrain(hours, window_of(0, 2), 1, {"purpose": "school"})
    assert out["windows"] == [] and out["plan_b"] is None
    assert [h["in_window"] for h in hours] == [True, True, True, False, False, False, False]


def test_all_avoid_in_window_says_so_and_lists_options_in_order():
    out = plan.constrain(hrs("AAAGGGG"), window_of(0, 2), 1, {"purpose": "school"})
    assert out["no_low_risk"] is True and out["must_go"] is None
    codes = [o["code"] for o in out["options"]]
    assert codes == ["shift_window", "slow_spacing", "convoy", "dont_travel"]
    assert out["options"][0]["t"] == (T0 + timedelta(hours=3)).isoformat()   # first workable hour after the window


def test_ice_options_include_chains_and_named_stretches():
    named = [{"from_km": 4.2, "to_km": 4.8}]
    out = plan.constrain(hrs("AAA", "ice"), window_of(0, 2), 1, {"purpose": "day_trip"}, named)
    assert [o["code"] for o in out["options"]] == ["slow_named", "chains", "convoy", "dont_travel"]


def test_urgent_medical_always_gets_a_departure_and_no_dont_travel():
    out = plan.constrain(hrs("AAAA"), window_of(0, 2), 1, {"purpose": "urgent_medical"})
    assert out["no_low_risk"] is True and out["must_go"]["t"] == T0.isoformat()
    assert "dont_travel" not in [o["code"] for o in out["options"]]


def test_window_shorter_than_the_trip_is_infeasible_not_a_guess():
    out = plan.constrain(hrs("GGG"), lambda h: False, 1, {})
    assert out["infeasible"] == "no_departure_in_window" and out["windows"] == []


def test_widening_the_window_never_removes_an_option():
    hours = hrs("AGCAGGAC")
    narrow = {w["best"] for w in plan.constrain([dict(h) for h in hours], window_of(1, 3), 1, {})["windows"]}
    wide = plan.constrain([dict(h) for h in hours], window_of(0, 7), 1, {})["windows"]
    covered = lambda t: any(w["start"] <= t < w["end"] for w in wide)
    assert all(covered(t) for t in narrow)


def test_ties_pick_the_earliest_hour():
    w = plan.constrain(hrs("GGG"), window_of(0, 2), 1, {})["windows"]
    assert w[0]["best"] == T0.isoformat()


def test_ice_on_the_way_back_makes_the_departure_avoid():
    # 24 Jan 2026 replay: leaving at 15:00 the way up has no likely-icy stretch, but the drive back after the
    # 2-hour stay starts after 17:00, when ice returns. The departure must show that and not be recommended.
    os.environ.pop("WX_FIXTURE", None)
    try:
        api._PLANS.clear()
        r = api.handler({"routeKey": "GET /trips/{id}/plan", "pathParameters": {"id": "shimla-theog-day"},
                         "queryStringParameters": {"demo": "1"}})
        b = json.loads(r["body"])
    finally:
        os.environ["WX_FIXTURE"] = os.path.join(os.path.dirname(__file__), "fixtures", "shimla_openmeteo.json")
        api._PLANS.clear()
    h15 = next(h for h in b["hours"] if h["t"].startswith("2026-01-24T15:00"))
    up = next(r for r in h15["reasons"] if r["code"] == "ice")
    back = next(r for r in h15["reasons"] if r["code"] == "ice_return")
    assert up["high"] == 0 and back["high"] > 0 and h15["level"] == "avoid"
    assert b["windows"][0]["best"] == "2026-01-24T12:30:00+05:30"     # the fixed replay result still holds
    assert not any(w["start"] <= h15["t"] < w["end"] for w in b["windows"])


def test_light_dark_return_is_scored_as_return():
    r = plan.dark_reason(datetime(2026, 1, 10, 19, tzinfo=IST), datetime(2026, 1, 10, 20, tzinfo=IST),
                         31.1, 77.2, leg="return")
    assert r["code"] == "dark_return" and r["text"].startswith("Way back:")
