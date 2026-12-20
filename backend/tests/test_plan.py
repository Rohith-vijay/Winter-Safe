"""Trip plans: GET /trips/{id}/plan. Runs offline: Shimla weather fixture + the shipped METAR archive cache."""
import json
import os
from datetime import datetime, timedelta, timezone

HERE = os.path.dirname(__file__)
os.environ["WX_FIXTURE"] = os.path.join(HERE, "fixtures", "shimla_openmeteo.json")
os.environ["AI_DISABLED"] = "1"
os.environ.pop("TABLE_NAME", None)

from winter_safe import api, plan  # noqa: E402
from winter_safe.decisions import BANNED  # noqa: E402

IST = timezone(timedelta(hours=5, minutes=30))


def get(trip, **q):
    r = api.handler({"routeKey": "GET /trips/{id}/plan", "pathParameters": {"id": trip}, "queryStringParameters": q})
    return r["statusCode"], json.loads(r["body"])


def check_shape(b, n_max=24):
    assert 0 < len(b["hours"]) <= n_max
    for h in b["hours"]:
        assert h["level"] in ("go", "caution", "avoid") and 0 <= h["score"] <= 1
        assert h["reasons"] and all(r["code"] in ("fog", "ice", "ice_return", "closure", "dark", "dark_return") for r in h["reasons"])
        # the hour's level is the worst of its reasons
        assert plan.RANK[h["level"]] == max(plan.RANK[r["level"]] for r in h["reasons"])
    for w in b["windows"]:
        assert w["level"] != "avoid" and w["start"] <= w["best"] < w["end"]
    # nothing outside the person's window is ever recommended
    inside = {h["t"] for h in b["hours"] if h["in_window"]}
    assert all(w["best"] in inside or w["best"] not in {h["t"] for h in b["hours"]} for w in b["windows"])
    assert b["card"]["needs_approval"]
    text = " ".join([b["card"]["headline"], *b["card"]["facts"]] + [r["text"] for h in b["hours"] for r in h["reasons"]])
    assert not any(w in text.lower() for w in BANNED)


def test_bus_evening_then_dawn_recheck():
    code, ev = get("lko-bus-3", demo="1")
    assert code == 200
    check_shape(ev)
    assert ev["brief"]["outlook"]["probability"] == 0.57  # real evening of 16 Dec 2025 at Lucknow airport
    assert ev["card"]["action"] == "warn"
    fog = [h for h in ev["hours"] if h["reasons"][0].get("probability") is not None]
    assert fog and all(f["reasons"][0]["probability"] <= 0.57 for f in fog)  # lift can only lower it
    # Every departure that arrives by 07:45 is in the fog: nothing is recommended, the plan says so and the first
    # option is to change the window (10:00 is the first hour without a strong fog signal).
    assert ev["windows"] == [] and ev["no_low_risk"] is True
    assert ev["options"][0] == {"code": "shift_window", "t": "2025-12-17T10:00:00+05:30",
                                "arrive": "2025-12-17T10:40:00+05:30", "level": ev["options"][0]["level"],
                                "strong_until": "2025-12-17T10:00:00+05:30", "weak_until": "2025-12-17T12:00:00+05:30",
                                "outlook_ends": True}
    assert [o["code"] for o in ev["options"]][-1] == "dont_travel"
    assert any("No low-risk option in your window" in f for f in ev["card"]["facts"])
    code, dawn = get("lko-bus-3", demo="1", phase="recheck")
    assert code == 200
    assert dawn["brief"]["observed"]["vis_m"] < 100 and dawn["card"]["action"] == "hold"
    assert dawn["changed"] and dawn["changed"]["before"]["action"] == "warn"


def test_mountain_hours_carry_segments_and_return_time():
    at = datetime(2026, 12, 18, 7, tzinfo=IST).isoformat()
    code, b = get("shimla-theog-day", at=at)
    assert code == 200
    check_shape(b)
    assert all(len(h["segments"]) == len(b["route"]) for h in b["hours"])
    assert all(set(h["segments"]) <= set("HCN") for h in b["hours"])
    if b["windows"]:
        assert "return" in b["brief"] and b["brief"]["best"]


def test_snow_three_hour_steps_and_deadline():
    code, b = get("gurez-move-g9", demo="1", deadline="2026-01-22")
    assert code == 200 and b["step_hours"] == 3
    check_shape(b)
    ts = [datetime.fromisoformat(h["t"]) for h in b["hours"]]
    assert all((b2 - a).total_seconds() == 3 * 3600 for a, b2 in zip(ts, ts[1:]))
    assert b["constraint"] == {"deadline": "2026-01-22"} and b["card"]["profile"] == "maternal_move"


def test_same_plan_same_card_and_unknown_trip():
    _, a = get("gurez-move-g9", demo="1")
    _, b = get("gurez-move-g9", demo="1")
    assert a["card"]["id"] == b["card"]["id"]  # re-planning does not flood the decision log
    assert get("nope", demo="1")[0] == 404


def test_windows_rank_fit_first():
    t0 = datetime(2026, 1, 1, 6, tzinfo=IST)

    def h(k, level, score):
        d = t0 + timedelta(hours=k)
        return {"t": d.isoformat(), "arrive": (d + timedelta(minutes=30)).isoformat(), "level": level,
                "score": score, "reasons": []}
    hours = [h(0, "go", 0.0), h(1, "avoid", 0.9), h(2, "caution", 0.2), h(3, "caution", 0.3), h(4, "avoid", 1)]
    win = plan.windows(hours, 1, fits=lambda x: x["t"] >= hours[2]["t"])
    assert [w["start"] for w in win] == [hours[2]["t"], hours[0]["t"]]
    assert win[0]["fits"] and not win[1]["fits"] and win[0]["end"] == hours[4]["t"]


def test_what_changed_survives_reloads():
    # Reloading either plan in any order must not lose the 5:30 am "what changed" banner.
    for _ in range(2):
        get("lko-bus-3", demo="1", phase="recheck")
        get("lko-bus-3", demo="1")
    code, dawn = get("lko-bus-3", demo="1", phase="recheck")
    assert code == 200 and dawn["changed"]
    assert dawn["changed"]["before"]["action"] == "warn" and dawn["changed"]["now"]["action"] == "hold"
    code, eve = get("lko-bus-3", demo="1")
    assert eve["changed"] is None  # nothing earlier than the 8 pm plan
