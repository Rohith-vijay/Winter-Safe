"""HTTP API (API Gateway HTTP API -> one Lambda) and the scheduled evening job.

Routes
  GET   /roads                                 roads with terrain data
  GET   /roads/{id}/journey?date&depart&reverse&speed
  GET   /roads/{id}/plan?date&reverse&speed    best departure + decision card
  GET   /sites                                 school sites
  GET   /sites/{id}/outlook                    evening fog outlook card
  POST  /sites/{id}/calibrate                  clear-day photo + board boxes
  POST  /sites/{id}/reading                    6 am photo -> visibility -> card
  GET   /snow/plan                             ranked cases + card
  PATCH /snow/cases/{id}                       update a case status (arrival closes it)
  GET   /cards                                 recent decision cards
  POST  /cards/{id}/explain                    AI message for an audience/language
  POST  /cards/{id}/approve                    person approves -> message sent
"""
from __future__ import annotations

import base64
import json
import os
import time
from datetime import date, datetime, timedelta, timezone

import numpy as np

from . import decisions, explain, ice, snow, store, visibility
from .weather import Hourly, metar, open_meteo, open_meteo_archive, parse_open_meteo

DATA = os.path.join(os.path.dirname(__file__), "..", "data")
MODEL_DIR = os.environ.get("MODEL_DIR", os.path.join(os.path.dirname(__file__), "..", "models"))
IST = timezone(timedelta(hours=5, minutes=30))
_WX: dict[tuple, tuple[float, Hourly]] = {}
_MODELS: dict[str, object] = {}


# ------------------------------------------------------------------ helpers

def _json(path):
    with open(os.path.join(DATA, path)) as f:
        return json.load(f)


def weather(lat: float, lon: float, day: date | None = None) -> Hourly:
    """Forecast with a 30-minute cache per location. WX_FIXTURE lets tests run offline.

    A `day` more than 2 days in the past replays real archived weather for that day
    (honest demo of a real snowy day instead of an invented scenario)."""
    fixture = os.environ.get("WX_FIXTURE")
    if fixture:
        with open(fixture) as f:
            return parse_open_meteo(json.load(f))
    if day is not None and day < datetime.now(IST).date() - timedelta(days=2):
        return open_meteo_archive(lat, lon, (day - timedelta(days=2)).isoformat(), (day + timedelta(days=1)).isoformat())
    key = (round(lat, 2), round(lon, 2))
    hit = _WX.get(key)
    if hit and time.time() - hit[0] < 1800:
        return hit[1]
    wx = open_meteo(lat, lon)
    _WX[key] = (time.time(), wx)
    return wx


def fog_model(station: str):
    if station not in _MODELS:
        import joblib
        path = os.path.join(MODEL_DIR, f"fog_{station}.joblib")
        _MODELS[station] = joblib.load(path) if os.path.exists(path) else None
    return _MODELS[station]


def site(site_id: str) -> dict:
    for s in _json("sites.json")["sites"]:
        if s["id"] == site_id:
            saved = store.get(f"site#{site_id}", "boards")
            return s | ({"boards": saved["boards"]} if saved else {})
    raise KeyError(site_id)


def _day(q: dict) -> date:
    return date.fromisoformat(q["date"]) if q.get("date") else datetime.now(IST).date()


def _save(card: dict) -> dict:
    store.put("cards", f"{card['created']}#{card['id']}", card)
    store.put(f"card#{card['id']}", "card", card)
    return card


def _image(body: dict) -> np.ndarray:
    raw = base64.b64decode(body["image_b64"].split(",")[-1])
    if len(raw) > 8_000_000:
        raise ValueError("image too large; resize to about 1280 px before upload")
    return visibility.luminance(visibility.load_image(raw))


# ------------------------------------------------------------------ handlers

def roads(_p, _q, _b):
    return ice.list_roads()


def road_journey(p, q, _b):
    road = ice.Road.load(p["id"])
    hh, mm = (q.get("depart") or "10:00").split(":")
    depart = datetime.combine(_day(q), datetime.min.time(), IST).replace(hour=int(hh), minute=int(mm))
    wx = weather(float(road.lat.mean()), float(road.lon.mean()), _day(q))
    return ice.journey(road, wx, depart, float(q.get("speed", 25)), q.get("reverse") == "1")


def road_plan(p, q, _b):
    road = ice.Road.load(p["id"])
    d = _day(q)
    wx = weather(float(road.lat.mean()), float(road.lon.mean()), d)
    kw = {"speed_kmh": float(q.get("speed", 25)), "reverse": q.get("reverse") == "1"}
    start = datetime.combine(d, datetime.min.time(), IST).replace(hour=7)
    plan = ice.best_departure(road, wx, start, start.replace(hour=17), **kw)
    j = ice.journey(road, wx, datetime.fromisoformat(plan["best"]["depart"]), **kw)
    return {"plan": plan, "journey": j, "card": _save(decisions.mountain(road.name, plan, j))}


def sites(_p, _q, _b):
    return [{k: v for k, v in s.items() if k != "boards"} | {"calibrated": bool(site(s["id"]).get("boards"))}
            for s in _json("sites.json")["sites"]]


def site_outlook(p, q, _b):
    s = site(p["id"])
    model = fog_model(s["station"]) if s.get("station") else None
    outlook = None
    if model is not None:
        from .fog import normalise_live
        outlook = model.outlook(normalise_live(metar(s["station"], 30)), int(q.get("limit", s["limit_m"])))
    return _save(decisions.school_evening(s, outlook))


def site_calibrate(p, _q, b):
    lum = _image(b)
    boards = visibility.calibrate(lum, b["boards"])
    rows = [{"distance_m": x.distance_m, "box": list(x.box), "background": list(x.background),
             "clear_contrast": round(x.clear_contrast, 3)} for x in boards]
    store.put(f"site#{p['id']}", "boards", {"boards": rows})
    return {"site": p["id"], "boards": rows}


def site_reading(p, _q, b):
    s = site(p["id"])
    if not s.get("boards"):
        raise ValueError("site not calibrated: send a clear-day photo to /calibrate first")
    boards = [visibility.Board(x["distance_m"], tuple(x["box"]), tuple(x["background"]), x["clear_contrast"])
              for x in s["boards"]]
    reading = visibility.estimate(_image(b), boards)
    model = fog_model(s["station"]) if s.get("station") else None
    clearing = model.clearing_for(s["limit_m"]) if model else None
    now = datetime.now(IST)
    store.put(f"site#{p['id']}", f"reading#{now.isoformat()}", reading)
    return _save(decisions.school_morning(s, reading, clearing, now))


def _cases() -> list[snow.Case]:
    today = datetime.now(IST).date()
    rows = store.query("cases")
    if not rows:  # seed synthetic demo cases once
        for c in _json("demo_cases.json")["cases"]:
            a, z = c["due_days"]
            store.put("cases", c["id"], {"id": c["id"], "village": c["village"], "road_id": c["road_id"],
                                         "due_from": (today + timedelta(days=a)).isoformat(),
                                         "due_to": (today + timedelta(days=z)).isoformat(),
                                         "high_risk": c["high_risk"], "travel_hours": c["travel_hours"],
                                         "status": c["status"], "synthetic": True})
        rows = store.query("cases")
    return [snow.Case(r["id"], r["village"], r["road_id"], date.fromisoformat(r["due_from"]),
                      date.fromisoformat(r["due_to"]), r["high_risk"], r["travel_hours"], r["status"]) for r in rows]


def snow_plan(_p, _q, _b):
    now = datetime.now(timezone.utc)
    outlooks = {}
    for r in _json("snow_roads.json")["roads"]:
        road = snow.AccessRoad(**r)
        outlooks[road.id] = snow.closure_outlook(road, weather(road.pass_lat, road.pass_lon), now)
    ranked = snow.rank(_cases(), outlooks, now.astimezone(IST).date())
    return {"cases": ranked, "outlooks": outlooks, "card": _save(decisions.maternal("Kashmir demo", ranked, outlooks))}


def snow_case_update(p, _q, b):
    row = store.get("cases", p["id"])
    if row is None:
        raise KeyError(p["id"])
    if b.get("status") not in snow.STATUSES:
        raise ValueError(f"status must be one of {snow.STATUSES}")
    row["status"] = b["status"]
    row["updated"] = datetime.now(IST).isoformat()
    store.put("cases", p["id"], {k: v for k, v in row.items() if k not in ("pk", "sk")})
    return row


def cards(_p, q, _b):
    rows = store.query("cards")[-int(q.get("limit", 30)):]
    return list(reversed(rows))


def card_explain(p, _q, b):
    card = store.get(f"card#{p['id']}", "card")
    if card is None:
        raise KeyError(p["id"])
    return explain.explain(card, b.get("audience", "parents"), b.get("lang", "en"))


def card_approve(p, _q, b):
    card = store.get(f"card#{p['id']}", "card")
    if card is None:
        raise KeyError(p["id"])
    text = explain.explain(card, b.get("audience", "parents"), b.get("lang", "en"))
    card |= {"status": "approved", "approved_by": b.get("approved_by", "unknown"),
             "approved_at": datetime.now(IST).isoformat(), "sent_message": text}
    topic = os.environ.get("TOPIC_ARN")
    if topic:
        import boto3
        boto3.client("sns").publish(TopicArn=topic, Subject=f"Winter Safe: {card['headline']}"[:99],
                                    Message=text["message"] + "\n\n" + "\n".join(card["facts"]))
        card["sent"] = True
    # _save writes both the card record and its row in the decision log, so the log shows the approval.
    return _save({k: v for k, v in card.items() if k not in ("pk", "sk")})


ROUTES = {
    "GET /roads": roads, "GET /roads/{id}/journey": road_journey, "GET /roads/{id}/plan": road_plan,
    "GET /sites": sites, "GET /sites/{id}/outlook": site_outlook, "POST /sites/{id}/calibrate": site_calibrate,
    "POST /sites/{id}/reading": site_reading, "GET /snow/plan": snow_plan,
    "PATCH /snow/cases/{id}": snow_case_update, "GET /cards": cards,
    "POST /cards/{id}/explain": card_explain, "POST /cards/{id}/approve": card_approve,
}


def _resp(code: int, body) -> dict:
    return {"statusCode": code, "headers": {"content-type": "application/json"},
            "body": json.dumps(body, default=str)}


def handler(event, _ctx=None):
    fn = ROUTES.get(event.get("routeKey", ""))
    if fn is None:
        return _resp(404, {"error": "no such route"})
    body = event.get("body") or "{}"
    if event.get("isBase64Encoded"):
        body = base64.b64decode(body).decode()
    try:
        return _resp(200, fn(event.get("pathParameters") or {}, event.get("queryStringParameters") or {},
                             json.loads(body)))
    except KeyError as e:
        return _resp(404, {"error": f"not found: {e}"})
    except (ValueError, TypeError) as e:
        return _resp(400, {"error": str(e)})
    except OSError as e:  # upstream weather/airport service failed or rate-limited us
        return _resp(502, {"error": f"weather data source unavailable, try again shortly ({e})"})


def evening_job(_event=None, _ctx=None):
    """EventBridge at 20:15 IST: outlook card for every site with a fog model."""
    made = []
    for s in _json("sites.json")["sites"]:
        if s.get("station"):
            made.append(site_outlook({"id": s["id"]}, {}, {})["id"])
    return {"cards": made}
