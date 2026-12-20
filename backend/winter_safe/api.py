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
  GET   /trips                                 demo trips (bus, mountain day trip, maternal move)
  GET   /trips/{id}/plan?at|demo&phase&arrive_by|back_by|deadline
                                               hours scored with reasons, windows, brief, card
  GET   /reports?trip_id                       live hazard pins (2 h, unconfirmed/confirmed)
  POST  /reports                               {lat, lon, kind} -> pin + hold cards for trips within 300 m
  POST  /reports/{id}/confirm                  person in charge confirms a pin
  POST  /sos                                   {lat, lon, kind, trip_id?} -> number to call, message, hospitals
  POST  /trips/{id}/start | arrived | location overdue check (one-shot schedule / local timer)
  GET   /trips/{id}/journey                    journey status
"""
from __future__ import annotations

import base64
import contextvars
import json
import os
import time
import uuid
from datetime import date, datetime, timedelta, timezone

import numpy as np

from . import advisor, decisions, explain, geo, ice, plan, snow, store, visibility, ways, winter_now, zones
from .weather import (ARCHIVE_ONLY, ArchiveMissing, Hourly, metar, metar_archive, metar_doc, open_meteo_archive,
                      open_meteo_doc, parse_open_meteo)

DATA = os.path.join(os.path.dirname(__file__), "..", "data")
MODEL_DIR = os.environ.get("MODEL_DIR", os.path.join(os.path.dirname(__file__), "..", "models"))
IST = timezone(timedelta(hours=5, minutes=30))
_WX: dict[tuple, tuple[float, Hourly]] = {}
_MODELS: dict[str, object] = {}


# ------------------------------------------------------------------ helpers

def _json(path):
    with open(os.path.join(DATA, path)) as f:
        return json.load(f)


def weather(lat: float, lon: float, day: date | None = None, days_after: int = 1) -> Hourly:
    """Forecast with a 30-minute cache per location. WX_FIXTURE lets tests run offline.

    A `day` more than 2 days in the past replays real archived weather for that day
    (honest demo of a real snowy day instead of an invented scenario)."""
    fixture = os.environ.get("WX_FIXTURE")
    if fixture:
        with open(fixture) as f:
            return parse_open_meteo(json.load(f))
    if day is not None and day < datetime.now(IST).date() - timedelta(days=2):
        return open_meteo_archive(lat, lon, (day - timedelta(days=2)).isoformat(),
                                  (day + timedelta(days=days_after)).isoformat())
    key = (round(lat, 2), round(lon, 2))
    hit = _WX.get(key)
    if hit and time.time() - hit[0] < WX_FRESH_S:
        FETCHED.set(hit[2])
        return hit[1]
    doc, fetched = _shared_fetch(f"wx#{key[0]},{key[1]}", lambda: open_meteo_doc(lat, lon), WX_FRESH_S, WX_KEEP_S)
    wx = parse_open_meteo(doc)
    _WX[key] = (time.time(), wx, fetched)
    return wx


FOG_TRAINED_THROUGH = date(2026, 3, 31)  # last day of the last winter in the fog models' training data
WX_FRESH_S = 3600        # a live forecast is shared by every Lambda instance for 1 hour
WX_KEEP_S = 6 * 3600     # if Open-Meteo refuses us (rate limit, outage), serve the last copy for up to 6 h
METAR_FRESH_S = 600      # airport observations change every 30-60 min
FETCHED: contextvars.ContextVar[int | None] = contextvars.ContextVar("fetched", default=None)


def _shared_fetch(pk: str, fetch, fresh_s: int, keep_s: int):
    """Fetch a live document once per `fresh_s` for all Lambda instances (stored in DynamoDB with a TTL).

    Returns (doc, fetched_at_epoch). On a network or HTTP error (e.g. 429 from Open-Meteo) the last
    stored copy is used while it is younger than `keep_s`; with no copy, the error is raised."""
    row = store.get(pk, "latest")
    now = int(time.time())
    if row and now - int(row["fetched"]) < fresh_s:
        FETCHED.set(int(row["fetched"]))
        return json.loads(row["doc"]), int(row["fetched"])
    try:
        doc = fetch()
    except OSError:
        if row:
            FETCHED.set(int(row["fetched"]))
            return json.loads(row["doc"]), int(row["fetched"])
        raise
    store.put(pk, "latest", {"doc": json.dumps(doc), "fetched": now, "expires_at": now + keep_s})
    FETCHED.set(now)
    return doc, now


def _live_metar(station: str, hours: int) -> list[dict]:
    doc, _ = _shared_fetch(f"metar#{station}#{hours}", lambda: metar_doc(station, hours), METAR_FRESH_S, 3 * 3600)
    return metar(station, hours, doc=doc)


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
        outlook = model.outlook(normalise_live(_live_metar(s["station"], 30)), int(q.get("limit", s["limit_m"])))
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
    aud, lang = b.get("audience", "parents"), b.get("lang", "en")
    out = _word(card, aud, lang)
    store.put(f"card#{p['id']}", f"draft#{aud}#{lang}", out)  # approval sends exactly this text
    return out


def card_approve(p, _q, b):
    card = store.get(f"card#{p['id']}", "card")
    if card is None:
        raise KeyError(p["id"])
    aud, lang = b.get("audience", "parents"), b.get("lang", "en")
    # Send the draft the person read and approved; only word a new one if they never drafted.
    draft = store.get(f"card#{p['id']}", f"draft#{aud}#{lang}")
    text = {k: v for k, v in draft.items() if k not in ("pk", "sk")} if draft else _word(card, aud, lang)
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


# ------------------------------------------------------------------ trips

def trip(trip_id: str) -> dict:
    for t in _json("trips.json")["trips"]:
        if t["id"] == trip_id:
            return t
    raise KeyError(trip_id)


def trips(_p, _q, _b):
    keep = ("id", "type", "name", "person", "constraint", "purpose", "group", "vehicle", "contacts", "route_note",
            "demo_at", "demo_recheck_at")
    return [{k: t[k] for k in keep if k in t} for t in _json("trips.json")["trips"]]


def _at(t: dict, q: dict) -> tuple[datetime, str]:
    """When the plan is made: ?at=ISO, ?demo=1 (the trip's replay day; phase=recheck for the dawn check) or now."""
    if q.get("at"):
        at = datetime.fromisoformat(q["at"])
        return (at if at.tzinfo else at.replace(tzinfo=IST)).astimezone(IST), "pinned"
    if q.get("demo") == "1":
        key = "demo_recheck_at" if q.get("phase") == "recheck" and t.get("demo_recheck_at") else "demo_at"
        return datetime.fromisoformat(t[key]).astimezone(IST), "demo"
    return datetime.now(IST), "live"


def _fog_obs(station: str, at: datetime):
    """Airport observations up to `at` (local naive times): live METAR, or the archive for a past day."""
    import pandas as pd
    from io import StringIO
    from .fog import normalise_iem, normalise_live
    if at < datetime.now(IST) - timedelta(days=2):
        d = at.date()
        csv = metar_archive(station, (d - timedelta(days=2)).isoformat(), (d + timedelta(days=1)).isoformat())
        obs = normalise_iem(pd.read_csv(StringIO(csv), na_values=["M", "T"]))
    else:
        obs = normalise_live(_live_metar(station, 40))
    return obs[obs.t <= at.replace(tzinfo=None)]


def _save_once(key: str, card: dict) -> dict:
    """Re-planning the same trip with the same result returns the same card (keeps its approval)."""
    ref = store.get(key, "card")
    if ref:
        old = store.get(f"card#{ref['id']}", "card")
        if old and old["action"] == card["action"] and old["headline"] == card["headline"] and old["facts"] == card["facts"]:
            return old
    _save(card)
    store.put(key, "card", {"id": card["id"]})
    return card


BEDROCK_DAILY_CAP = int(os.environ.get("BEDROCK_DAILY_CAP", "200"))


def _word(card: dict, audience: str, lang: str) -> dict:
    """Word a message with Bedrock, at most BEDROCK_DAILY_CAP calls per day (IST) across all instances.
    Over the cap, or with AI disabled, the template words it: the app never depends on the AI."""
    if os.environ.get("AI_DISABLED") == "1" or lang not in explain.LANGS:
        return explain.explain(card, audience, lang)
    day = datetime.now(IST).date().isoformat()
    if store.incr("usage#bedrock", day, int(time.time()) + 3 * 86400) > BEDROCK_DAILY_CAP:
        return explain.template(card) | {"ai_capped": True}
    return explain.explain(card, audience, lang)


def _ai_client():
    """A Bedrock client for one request, or None when AI is off or today's cap is used up."""
    if os.environ.get("AI_DISABLED") == "1":
        return None
    day = datetime.now(IST).date().isoformat()
    if store.incr("usage#bedrock", day, int(time.time()) + 3 * 86400) > BEDROCK_DAILY_CAP:
        return None
    try:
        import boto3
        return boto3.client("bedrock-runtime")
    except Exception:
        return None


def trip_advise(p, q, b):
    """'Ask Winter Safe': the plan fitted to the traveller's own words. The engine chooses; AI only reads and words."""
    t = trip(p["id"])
    pl = trip_plan(p, q, {})
    text = str(b.get("text", ""))[:500]
    client = _ai_client() if text.strip() else None
    s = advisor.understand(text, client) if text.strip() else {"mode": None, "with": [], "arrive_by": None, "leave_after": None, "source": "none"}
    if isinstance(b.get("situation"), dict):            # the person corrected a field on screen: their edit wins
        fix = advisor.clean(b["situation"])
        s = s | {k: v for k, v in fix.items() if v} | {"source": s.get("source", "none")}
    adv = advisor.advise(pl["trip"] | {"id": t["id"]}, pl, s)
    adv["message"] = advisor.word(adv, b.get("lang", "en"), client)
    return adv


_PLANS: dict[tuple, tuple[float, dict]] = {}


def trip_plan(p, q, _b):
    t = dict(trip(p["id"]))
    at, mode = _at(t, q)
    c = dict(t.get("constraint", {}))
    for k in ("arrive_by", "back_by"):
        if q.get(k):
            c = {k: q[k]}
    if q.get("deadline"):
        c = {"deadline": q["deadline"]}
    t["constraint"] = c
    key = (t["id"], at.isoformat(timespec="minutes"), json.dumps(c, sort_keys=True))
    hit = _PLANS.get(key)
    if not hit or (mode == "live" and time.time() - hit[0] > 600):
        FETCHED.set(None)
        built = _build_plan(t, at)
        built["wx_fetched_at"] = FETCHED.get() if mode == "live" else None  # shown as "forecast from HH:MM"
        # The shipped fog models were trained on every winter up to 2025-26, so a fog plan for any day up to
        # then replays a night the model has already seen: it shows behaviour, not accuracy (docs/ACCURACY.md).
        built["seen_in_training"] = t["type"] in ("school_bus", "fog_drive") and at.date() <= FOG_TRAINED_THROUGH
        hit = (time.time(), built)
        _PLANS[key] = hit
    out = dict(hit[1])
    card = _save_once(f"trip#{t['id']}", out.pop("_card"))
    out["card"] = card
    # What changed since the previous plan for this trip (e.g. the 8 pm plan vs the 5:30 am re-check).
    # Every plan time keeps its own summary, so the comparison is always "the latest earlier plan
    # within 24 h", however often either one is reloaded: the demo is repeatable.
    pk = f"trip#{t['id']}"
    best = out["windows"][0]["best"] if out["windows"] else None
    now_sum = {"at": at.isoformat(), "action": card["action"], "headline": card["headline"], "best": best}
    store.put(pk, f"sum#{now_sum['at']}", now_sum)
    earlier = [r for r in store.query(pk, "sum#")
               if r["at"] < now_sum["at"] and datetime.fromisoformat(r["at"]) >= at - timedelta(hours=24)]
    prev = max(earlier, key=lambda r: r["at"]) if earlier else None
    out["changed"] = None
    if prev and (prev["action"] != card["action"] or prev["best"] != best):
        out["changed"] = {"since": prev["at"], "before": {k: v for k, v in prev.items() if k not in ("pk", "sk")},
                          "now": now_sum}
    out |= {"at": at.isoformat(), "mode": mode, "constraint": c}
    return out


# Airports with a trained fog model (lat, lon): used to cap confidence on routes far from them.
STATIONS = {"VIDP": (28.5665, 77.1031), "VILK": (26.7606, 80.8893)}


def _road_features(road_id: str) -> dict | None:
    path = os.path.join(DATA, "road_features", f"{road_id}.json")
    if not os.path.exists(path):
        return None
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def _with_road_facts(t: dict, s: dict) -> dict:
    """Fog trips: how far the route runs from the trained airport (median point), and OSM road features."""
    t = dict(t)
    if t.get("road_features_id"):
        rf = _road_features(t["road_features_id"])
        if rf:
            t["road_features"] = {k: rf[k] for k in ("name", "road_km", "divided_share", "lanes_km", "lit_km",
                                                     "lit_unknown_share", "source", "retrieved", "note")}
            t.setdefault("route", rf["route"])
    st = STATIONS.get(s.get("station"))
    if st and t.get("route"):
        d = sorted(geo.haversine_m(st[0], st[1], a, b) / 1000 for a, b in t["route"])
        t["station_km"] = round(d[len(d) // 2], 1)
    return t


def _build_plan(t: dict, at: datetime) -> dict:
    pub = {k: t[k] for k in ("id", "type", "name", "person", "contacts", "route_note", "destination", "history",
                             "purpose", "group", "vehicle", "site", "illustrative") if k in t}
    along = _json("landmarks.json")["trips"].get(t["id"], []) if os.path.exists(os.path.join(DATA, "landmarks.json")) else []
    pub["along"] = along
    if t["type"] in ("school_bus", "fog_drive"):
        s = site(t["site"])
        t = _with_road_facts(t, s)
        pub |= {k: t[k] for k in ("station_km", "road_features") if k in t}
        model = fog_model(s["station"]) if s.get("station") else None
        evening = at.date() if at.hour >= 20 else at.date() - timedelta(days=1)
        outlook = clearing = observed = None
        if model is not None:
            obs = _fog_obs(s["station"], at)
            cut = datetime.combine(evening, datetime.min.time()).replace(hour=20)
            outlook = model.outlook(obs[obs.t <= cut], s["limit_m"])
            clearing = model.clearing_for(s["limit_m"])
            if 5 <= at.hour < 12 and len(obs):
                last = obs.iloc[-1]
                lt = last.t.to_pydatetime().replace(tzinfo=IST)
                if at - lt <= timedelta(hours=2):
                    vis = int(round(float(last.vis)))
                    observed = {"at": lt.isoformat(), "vis_m": vis, "below_limit": vis < outlook["limit_m"],
                                "station": s["station"]}
        pl = plan.fog_plan(t, s, at, outlook, clearing, observed, evening)
        card = decisions.trip_bus(t, s, pl, outlook, observed)
        fog_hours = [h for h in pl["hours"] if h["reasons"][0]["level"] != "go"]
        strong = [h for h in pl["hours"] if h["level"] == "avoid"]
        sig = {}
        if strong:   # the same wording as the card: strong signal until X, weaker signal until Y
            first_after = next((h["t"] for h in pl["hours"] if h["t"] > strong[0]["t"] and h["level"] != "avoid"), None)
            sig = plan.signal_until(pl["hours"], first_after) if first_after else {}
        brief = {"stretches": [{"from_km": 0, "to_km": plan.route_km(t["route"]), "level": "fog", "whole_route": True,
                                **sig}] if fog_hours else [],
                 "outlook": outlook and {k: outlook[k] for k in ("probability", "limit_m", "station", "evening", "track_record")},
                 "clearing": clearing, "observed": observed}
        route = [[a, b, None] for a, b in t["route"]]
    elif t["type"] == "mountain_drive":
        road = ice.Road.load(t["road"])
        wx = weather(float(road.lat.mean()), float(road.lon.mean()), at.date())
        pl = plan.ice_plan(t, road, wx, at)
        card = decisions.trip_mountain(t, pl)
        brief = {"stretches": pl.get("stretches", []), "stretches_for": pl.get("stretches_for"),
                 "return": pl.get("return"), "best_journey": pl.get("best_journey")}
        route = pl["route"]
        pub["length_km"] = round(float(road.dist[-1]) / 1000, 1)
    elif t["type"] == "maternal_move":
        road = next(snow.AccessRoad(**r) for r in _json("snow_roads.json")["roads"] if r["id"] == t["snow_road"])
        wx = weather(road.pass_lat, road.pass_lon, at.date(), days_after=4)
        c = t["case"]
        today = at.date()
        case = snow.Case(c["id"], c["village"], t["snow_road"], today + timedelta(days=c["due_days"][0]),
                         today + timedelta(days=c["due_days"][1]), c["high_risk"], c["travel_hours"], c["status"])
        con = t.get("constraint", {})
        deadline = (date.fromisoformat(con["deadline"]) if con.get("deadline") else
                    today + timedelta(days=con["deadline_days"]) if con.get("deadline_days") is not None else None)
        outlook = snow.closure_outlook(road, wx, at.astimezone(timezone.utc))
        pri = snow.priority(case, outlook, today) | {"due_from": case.due_from.isoformat(), "due_to": case.due_to.isoformat()}
        pl = plan.snow_plan(t, road, wx, at, deadline)
        card = decisions.trip_snow(t, pl, pri, outlook)
        brief = {"stretches": [{"label": road.name, "lat": road.pass_lat, "lon": road.pass_lon, "level": "closure",
                                "closure_day": outlook["closure_day"], "threshold_confirmed": road.threshold_confirmed}],
                 "move_by": pri["move_by"], "priority": pri, "outlook": outlook,
                 "deadline": deadline.isoformat() if deadline else None}
        route = [[a, b, None] for a, b in t["route"]]
    else:
        raise ValueError(f"unknown trip type {t['type']}")
    if ARCHIVE_ONLY.get():          # a replay: the card is proposed at the replayed time, not the laptop's clock
        card["created"] = at.isoformat()
    win = pl["windows"]
    brief["best"] = win[0]["best"] if win else None
    brief["plan_b"] = pl.get("plan_b")
    brief["must_go"] = pl.get("must_go")
    return {"trip": pub, "hours": pl["hours"], "step_hours": pl["step_hours"], "windows": win, "brief": brief,
            "route": route, "_card": card, "no_low_risk": pl.get("no_low_risk", False),
            "options": pl.get("options", []), "infeasible": pl.get("infeasible")}


# ------------------------------------------------------------------ live hazards, SOS, overdue checks

REPORT_KINDS = ("fog", "skid", "closure")
SOS_KINDS = ("fog", "skid", "labour", "breakdown", "other")
REPORT_TTL_S = 2 * 3600
CONFIRM_M, CONFIRM_S, NEAR_ROUTE_M = 1000, 3600, 300


def _point(b: dict) -> tuple[float, float]:
    lat, lon = float(b["lat"]), float(b["lon"])
    if not (-90 <= lat <= 90 and -180 <= lon <= 180):
        raise ValueError("lat/lon out of range")
    return lat, lon


def _trip_points(t: dict) -> list:
    if t["type"] == "mountain_drive":
        road = ice.Road.load(t["road"])
        return [[float(a), float(b)] for a, b in zip(road.lat, road.lon)]
    if "route" not in t and t.get("road_features_id"):
        return (_road_features(t["road_features_id"]) or {}).get("route", [])
    return t["route"]


def _now(b: dict) -> datetime:
    """Server time, or a pinned time for the repeatable demo (body `at`)."""
    if b.get("at"):
        at = datetime.fromisoformat(b["at"])
        return (at if at.tzinfo else at.replace(tzinfo=IST)).astimezone(IST)
    return datetime.now(IST)


def _reports_pk() -> str:
    """Demo requests (replayed days) and live requests keep separate report lists, so a demo trip never
    reacts to a real report and a real trip never reacts to one made while trying the demo."""
    return "reports#demo" if ARCHIVE_ONLY.get() else "reports"


def _active_reports(now: datetime) -> list[dict]:
    """Reports from the last 2 hours of `now` (expiry is also enforced by the store and DynamoDB TTL)."""
    out = []
    for r in store.query(_reports_pk()):
        age = (now - datetime.fromisoformat(r["created"])).total_seconds()
        if 0 <= age < REPORT_TTL_S:
            out.append({k: v for k, v in r.items() if k not in ("pk", "sk")} | {"age_min": int(age // 60)})
    return out


def _put_report(r: dict) -> None:
    store.put(_reports_pk(), f"{r['created']}#{r['id']}", r)


def _hold_cards(r: dict) -> list[dict]:
    """A 'hold' card for every trip whose road passes within 300 m of the report."""
    out = []
    for t in _json("trips.json")["trips"]:
        where = geo.locate(r["lat"], r["lon"], _trip_points(t))
        if where["dist_m"] <= NEAR_ROUTE_M:
            mode = "demo#" if ARCHIVE_ONLY.get() else ""
            card = _save_once(f"hold#{mode}{t['id']}#{r['cluster']}", decisions.report_hold(t, r, where))
            out.append({"trip_id": t["id"], "card_id": card["id"], "km": where["km"], "dist_m": where["dist_m"]})
    return out


def report_create(_p, _q, b):
    lat, lon = _point(b)
    if b.get("kind") not in REPORT_KINDS:
        raise ValueError(f"kind must be one of {REPORT_KINDS}")
    now = _now(b)
    r = {"id": uuid.uuid4().hex[:10], "kind": b["kind"], "lat": round(lat, 5), "lon": round(lon, 5),
         "trip_id": b.get("trip_id"), "created": now.isoformat(), "state": "unconfirmed",
         "expires_at": int(time.time()) + REPORT_TTL_S}  # real clock: DynamoDB TTL deletes on real time
    r["cluster"] = r["id"]
    # A second report of the same kind within 1 km and 1 hour confirms both.
    for o in _active_reports(now):
        close = geo.haversine_m(lat, lon, o["lat"], o["lon"]) <= CONFIRM_M
        recent = (now - datetime.fromisoformat(o["created"])).total_seconds() <= CONFIRM_S
        if o["kind"] == r["kind"] and close and recent:
            r["state"], r["cluster"], r["confirmed_by"] = "confirmed", o["cluster"], "second report"
            if o["state"] != "confirmed":
                o |= {"state": "confirmed", "confirmed_by": "second report"}
                _put_report({k: v for k, v in o.items() if k != "age_min"})
    _put_report(r)
    return {"report": r, "affected": _hold_cards(r)}


def report_list(_p, q, _b):
    rows = _active_reports(_now(q))
    if q.get("trip_id"):
        pts = _trip_points(trip(q["trip_id"]))
        rows = [x | {"where": geo.locate(x["lat"], x["lon"], pts)} for x in rows]
        rows = [x for x in rows if x["where"]["dist_m"] <= 5000]
    return rows


def report_confirm(p, _q, b):
    now = _now(b)
    hit = next((r for r in _active_reports(now) if r["id"] == p["id"]), None)
    if hit is None:
        raise KeyError(p["id"])
    hit |= {"state": "confirmed", "confirmed_by": b.get("by") or "person in charge"}
    _put_report({k: v for k, v in hit.items() if k != "age_min"})
    return {"report": hit, "affected": _hold_cards(hit)}


SOS_TEXT = {
    "fog": ("Stopped in dense fog", "घने कोहरे में रुके हैं"),
    "skid": ("Vehicle skidded", "गाड़ी फिसल गई है"),
    "labour": ("Labour has started", "प्रसव पीड़ा शुरू हो गई है"),
    "breakdown": ("Vehicle broke down", "गाड़ी खराब हो गई है"),
    "other": ("Emergency", "आपात स्थिति"),
}
SPECIALTY = ("eye", "dental", "ayurved", "unani", "homeo", "pathology", "scanning", "ivf", "laser", "lung",
             "neuro", "cancer", "gastro", "ortho", "netra", "chikitsa")


def _road_state(t: dict | None, at: datetime, me: tuple, fac: dict) -> tuple[bool, str]:
    """Is the way from `me` to the facility cut right now by likely ice or a possible snow closure on the trip road?"""
    if t is None:
        return True, "Road state unknown (no trip selected)"
    pts = _trip_points(t)
    a, f = geo.locate(*me, pts), geo.locate(fac["lat"], fac["lon"], pts)
    if f["dist_m"] > 3000:
        return True, "Off the trip road; road state unknown"
    lo, hi = sorted((a["km"], f["km"]))
    pl = _cached_plan(t, at)
    now = pl["hours"][0]
    if t["type"] == "mountain_drive":
        segs = now.get("segments", "")
        kms = [r[2] for r in pl["route"]]
        between = [s for s, k in zip(segs, kms) if lo - 0.2 <= k <= hi]
        n_high = between.count("H")
        if n_high:
            return False, f"{n_high} stretches likely icy on the way (km {lo:.1f} to {hi:.1f})"
        n_c = between.count("C")
        return True, f"{n_c} stretches near freezing on the way" if n_c else "No ice signal on the way right now"
    if t["type"] == "maternal_move":
        closure = next(r for r in now["reasons"] if r["code"] == "closure")
        road = next(r for r in _json("snow_roads.json")["roads"] if r["id"] == t["snow_road"])
        pk = geo.locate(road["pass_lat"], road["pass_lon"], pts)["km"]
        if lo <= pk <= hi and closure["level"] == "avoid":
            return False, f"Across {road['name'].split('(')[-1].rstrip(')')}, which may be closed now"
        return True, "Does not cross the pass" if not lo <= pk <= hi else "Across the pass; no closure signal yet"
    fog = [x for x in _active_reports(at) if x["kind"] == "fog"
           and geo.locate(x["lat"], x["lon"], pts)["dist_m"] <= NEAR_ROUTE_M]
    return True, f"{len(fog)} fog reports on the route" if fog else "No closure signal on the route"


_PLAN_BY_HOUR: dict[tuple, dict] = {}


def _cached_plan(t: dict, at: datetime) -> dict:
    key = (t["id"], at.replace(minute=0, second=0, microsecond=0).isoformat())
    if key not in _PLAN_BY_HOUR:
        _PLAN_BY_HOUR[key] = _build_plan(dict(t), at)
    return _PLAN_BY_HOUR[key]


def sos(_p, _q, b):
    lat, lon = _point(b)
    kind = b.get("kind")
    if kind not in SOS_KINDS:
        raise ValueError(f"kind must be one of {SOS_KINDS}")
    now = _now(b)
    t = trip(b["trip_id"]) if b.get("trip_id") else None
    dial = "108" if kind == "labour" else "112"
    link = f"https://maps.google.com/?q={lat:.5f},{lon:.5f}"
    en, hi = SOS_TEXT[kind]
    name = f" Trip: {t['name']}." if t else ""
    message = {
        "en": f"Winter Safe SOS: {en}. Location {lat:.5f}, {lon:.5f} {link} at {now:%H:%M}.{name} Calling {dial} now.",
        "hi": f"Winter Safe SOS: {hi}। स्थान {lat:.5f}, {lon:.5f} {link} ({now:%H:%M})।{name} अभी {dial} पर कॉल कर रहे हैं।",
    }
    near = []
    for f in _json("facilities.json")["facilities"]:
        if any(w in f["name"].lower() for w in SPECIALTY):
            continue
        d = geo.haversine_m(lat, lon, f["lat"], f["lon"])
        if d <= 60_000:
            near.append((d, f))
    near.sort(key=lambda x: x[0])
    hospitals = []
    for d, f in near[:6]:
        ok, state = _road_state(t, now, (lat, lon), f)
        hospitals.append({"name": f["name"], "lat": f["lat"], "lon": f["lon"], "straight_km": round(d / 1000, 1),
                          "emergency": f.get("emergency") == "yes", "reachable": ok, "road_state": state})
    hospitals.sort(key=lambda h: (not h["reachable"], h["straight_km"]))
    incident = {"id": uuid.uuid4().hex[:10], "kind": kind, "lat": lat, "lon": lon, "trip_id": b.get("trip_id"),
                "created": now.isoformat(), "dial": dial}
    store.put("sos", f"{incident['created']}#{incident['id']}", incident)
    return {"incident": incident, "dial": dial, "also": ["112", "108"], "message": message,
            "reachable_hospitals": hospitals,
            "source": "Hospital names and positions: OpenStreetMap contributors (ODbL). Distances are straight-line."}


# Overdue checks. AWS: a one-shot EventBridge Scheduler schedule invokes overdue_job. Locally: a timer.
_TIMERS: dict[str, object] = {}


def _travel_minutes(t: dict) -> int:
    if t["type"] in ("school_bus", "fog_drive"):
        return int(t.get("travel_minutes", 40))
    if t["type"] == "mountain_drive":
        road = ice.Road.load(t["road"])
        return int(round(float(road.dist[-1]) / 1000 / t.get("speed_kmh", 25) * 60))
    return int(t["case"]["travel_hours"] * 60)


def trip_start(p, _q, b):
    t = trip(p["id"])
    now = datetime.now(IST)
    expected = now + timedelta(minutes=_travel_minutes(t))
    check = expected + timedelta(minutes=30)
    if b.get("check_in_minutes") is not None:  # demo: fire the check sooner
        check = now + timedelta(minutes=float(b["check_in_minutes"]))
    j = {"id": uuid.uuid4().hex[:10], "trip_id": t["id"], "status": "started", "started_at": now.isoformat(),
         "expected_at": expected.isoformat(), "check_at": check.isoformat(), "last_location": None}
    if b.get("lat") is not None:
        lat, lon = _point(b)
        j["last_location"] = {"lat": lat, "lon": lon, "at": now.isoformat()}
    old = store.get("journey", t["id"])
    if old and old.get("status") == "started":
        _cancel_check(old)
    role, target = os.environ.get("SCHEDULER_ROLE_ARN"), os.environ.get("OVERDUE_FUNCTION_ARN")
    if role and target:
        import boto3
        name = f"ws-overdue-{t['id']}-{j['id']}"[:64]
        boto3.client("scheduler").create_schedule(
            Name=name, ScheduleExpression=f"at({check.astimezone(timezone.utc):%Y-%m-%dT%H:%M:%S})",
            ScheduleExpressionTimezone="UTC", FlexibleTimeWindow={"Mode": "OFF"}, ActionAfterCompletion="DELETE",
            Target={"Arn": target, "RoleArn": role, "Input": json.dumps({"trip_id": t["id"], "journey_id": j["id"]})})
        j["schedule"] = name
    else:
        import threading
        timer = threading.Timer(max(0.0, (check - now).total_seconds()), overdue_job,
                                args=({"trip_id": t["id"], "journey_id": j["id"]},))
        timer.daemon = True
        timer.start()
        _TIMERS[j["id"]] = timer
        j["schedule"] = "local-timer"
    store.put("journey", t["id"], j)
    return j


def _cancel_check(j: dict) -> None:
    if j.get("schedule", "").startswith("ws-overdue-"):
        import boto3
        try:
            boto3.client("scheduler").delete_schedule(Name=j["schedule"])
        except Exception:  # already fired and deleted itself
            pass
    timer = _TIMERS.pop(j["id"], None)
    if timer is not None:
        timer.cancel()


def trip_arrived(p, _q, _b):
    j = store.get("journey", p["id"])
    if j is None:
        raise KeyError(p["id"])
    _cancel_check(j)
    j |= {"status": "arrived", "arrived_at": datetime.now(IST).isoformat()}
    store.put("journey", p["id"], {k: v for k, v in j.items() if k not in ("pk", "sk")})
    return j


def trip_location(p, _q, b):
    j = store.get("journey", p["id"])
    if j is None:
        raise KeyError(p["id"])
    lat, lon = _point(b)
    j["last_location"] = {"lat": lat, "lon": lon, "at": datetime.now(IST).isoformat()}
    store.put("journey", p["id"], {k: v for k, v in j.items() if k not in ("pk", "sk")})
    return j


def trip_journey(p, _q, _b):
    return store.get("journey", p["id"]) or {"trip_id": p["id"], "status": "not_started"}


def overdue_job(event, _ctx=None):
    """Fired by the one-shot schedule (or local timer). Does nothing if arrival was confirmed."""
    j = store.get("journey", event["trip_id"])
    if not j or j["id"] != event["journey_id"] or j["status"] != "started":
        return {"skipped": True}
    t = trip(event["trip_id"])
    card = _save(decisions.overdue(t, j))
    j |= {"status": "overdue", "card_id": card["id"]}
    topic = os.environ.get("TOPIC_ARN")
    if topic:
        import boto3
        who = ", ".join(c["label"] for c in t.get("contacts", []))
        loc = j.get("last_location")
        link = f"\nhttps://maps.google.com/?q={loc['lat']:.5f},{loc['lon']:.5f}" if loc else ""
        boto3.client("sns").publish(TopicArn=topic, Subject=f"Winter Safe: {card['headline']}"[:99],
                                    Message="\n".join(card["facts"]) + link + f"\n\nContacts for this trip: {who}")
        j["notified"] = "sns"
    store.put("journey", t["id"], {k: v for k, v in j.items() if k not in ("pk", "sk")})
    _TIMERS.pop(j["id"], None)
    return {"card": card["id"]}


def trip_playback(p, q, _b):
    """Every stretch of the trip at the minute the vehicle reaches it, for the map playback.

    ?depart=ISO picks the departure (default: the plan's best), ?leg=return plays the way back of a round trip.
    Mountain roads use ice.journey; fog and snow trips walk the route at the trip's travel time and take the
    plan's fog or snow reason for the hour the vehicle is there."""
    t = trip(p["id"])
    pl = trip_plan(p, q, {})
    depart = datetime.fromisoformat(q.get("depart") or pl["brief"].get("best") or pl["hours"][0]["t"])
    if depart.tzinfo is None:
        depart = depart.replace(tzinfo=IST)
    out = {"trip": t["id"], "depart": depart.isoformat(), "leg": q.get("leg", "out"),
           "judgement": zones.JUDGEMENT, "stretches": []}
    if t["type"] == "mountain_drive":
        road = ice.Road.load(t["road"])
        at, _ = _at(t, q)
        wx = weather(float(road.lat.mean()), float(road.lon.mean()), at.date())
        rev = q.get("leg") == "return"
        if rev:
            first = ice.journey(road, wx, depart, t.get("speed_kmh", 25))
            depart = datetime.fromisoformat(first["arrive"]) + timedelta(hours=t.get("stay_hours", 2))
            out["depart"] = depart.isoformat()
        j = ice.journey(road, wx, depart, t.get("speed_kmh", 25), reverse=rev)
        geo_pts = zones.road_geometry(road, depart)
        order = list(range(len(road.dist)))[::-1] if rev else list(range(len(road.dist)))
        wet = bool(j["water"]["wet"])
        for k, seg in enumerate(j["segments"]):
            idx = order[k * 4:(k + 1) * 4 + 1]
            if len(idx) < 2:                      # the last stretch can be a single point: join it to the one before
                idx = order[k * 4 - 1:k * 4 + 1]
            g = [geo_pts[i] for i in order[k * 4:(k + 1) * 4]]
            z = zones.stretch_zones(seg, g, wet)
            out["stretches"].append({
                "km": seg["km"], "arrive": seg["arrive"], "level": seg["level"], "surface_c": seg["surface_c"],
                "sunlit": seg["sunlit"], "zones": z, "caption": zones.caption(seg, z, g),
                "path": [[round(float(road.lon[i]), 6), round(float(road.lat[i]), 6)] for i in idx]})
        zones.mark_coldest(out["stretches"])
        out["arrive"] = j["arrive"]
        out["water"] = j["water"]
        out["judgement"] = {**zones.JUDGEMENT, "coldest_n": zones.COLDEST_N}
        return out
    # Fog and snow trips: walk the route polyline at the plan's travel time.
    pts = _trip_points(t)
    km = [0.0]
    for a, b in zip(pts, pts[1:]):
        km.append(km[-1] + geo.haversine_m(a[0], a[1], b[0], b[1]) / 1000)
    total = km[-1] or 1.0
    travel = timedelta(minutes=t.get("travel_minutes", 40)) if t["type"] in ("school_bus", "fog_drive") \
        else timedelta(hours=t["case"]["travel_hours"])
    rows = {h["t"]: h for h in pl["hours"]}
    step = timedelta(hours=pl["step_hours"])
    for i in range(len(pts) - 1):
        when = depart + travel * (km[i] / total)
        row = next((h for ts, h in rows.items()
                    if datetime.fromisoformat(ts) <= when < datetime.fromisoformat(ts) + step), None)
        main = row["reasons"][0] if row else None
        z = []
        if main and main["code"] == "fog" and main["level"] != "go":
            z.append("fog")
        if main and main["code"] == "closure" and main["level"] == "avoid":
            z.append("danger")
        if row and any(r["code"].startswith("dark") for r in row["reasons"]):
            z.append("dark")
        seg = {"km": round(km[i], 2)}
        out["stretches"].append({"km": round(km[i], 2), "arrive": when.isoformat(),
                                 "level": main["level"] if main else "unknown", "zones": z,
                                 "caption": (f"km {km[i]:.1f}: " + main["text"]) if main and z else None,
                                 "path": [[pts[i][1], pts[i][0]], [pts[i + 1][1], pts[i + 1][0]]]})
    out["arrive"] = (depart + travel).isoformat()
    return out


def trip_ways(p, q, _b):
    """Transport options for the trip at ?t= (default: the plan's best departure), with the Winter Risk Index."""
    t = trip(p["id"])
    pl = trip_plan(p, q, {})
    first_in = next((h["t"] for h in pl["hours"] if h.get("in_window") is not False), pl["hours"][0]["t"])
    when = datetime.fromisoformat(q.get("t") or pl["brief"].get("best") or first_in)
    if when.tzinfo is None:
        when = when.replace(tzinfo=IST)
    return ways.options(pl["trip"] | {"id": t["id"]}, pl, when)


def fleet(_p, q, _b):
    """Every bus trip from the same site, with its current proposal: the fleet view on the plan screen."""
    out = []
    for t in _json("trips.json")["trips"]:
        if t.get("site") != q.get("site") or t["type"] != "school_bus":
            continue
        pl = trip_plan({"id": t["id"]}, q, {})
        c = pl["card"]
        out.append({"id": t["id"], "name": t["name"], "action": c["action"], "headline": c["headline"],
                    "arrive_by": t.get("constraint", {}).get("arrive_by"), "no_low_risk": pl.get("no_low_risk", False),
                    "route": t["route"]})
    return {"site": q.get("site"), "trips": out}


def winter_now_view(_p, q, _b):
    """Coarse fog and snow grid for the landing map: archived for the demo, shared for an hour live."""
    if q.get("demo") == "1":
        return winter_now.summarise(winter_now.demo_doc(), winter_now.DEMO_AT)
    doc, fetched = _shared_fetch("wx#winter-now", winter_now.live_doc, WX_FRESH_S, WX_KEEP_S)
    out = winter_now.summarise(doc, datetime.now(IST))
    out["fetched_at"] = datetime.fromtimestamp(fetched, IST).isoformat()
    return out


ROUTES = {
    "GET /roads": roads, "GET /roads/{id}/journey": road_journey, "GET /roads/{id}/plan": road_plan,
    "GET /sites": sites, "GET /sites/{id}/outlook": site_outlook, "POST /sites/{id}/calibrate": site_calibrate,
    "POST /sites/{id}/reading": site_reading, "GET /snow/plan": snow_plan,
    "PATCH /snow/cases/{id}": snow_case_update, "GET /cards": cards,
    "POST /cards/{id}/explain": card_explain, "POST /cards/{id}/approve": card_approve,
    "GET /trips": trips, "GET /trips/{id}/plan": trip_plan,
    "GET /reports": report_list, "POST /reports": report_create, "POST /reports/{id}/confirm": report_confirm,
    "POST /sos": sos, "POST /trips/{id}/advise": trip_advise, "POST /trips/{id}/start": trip_start, "POST /trips/{id}/arrived": trip_arrived,
    "POST /trips/{id}/location": trip_location, "GET /trips/{id}/journey": trip_journey,
    "GET /trips/{id}/playback": trip_playback, "GET /winter-now": winter_now_view,
    "GET /trips/{id}/ways": trip_ways, "GET /fleet": fleet,
}


def _resp(code: int, body) -> dict:
    return {"statusCode": code, "headers": {"content-type": "application/json"},
            "body": json.dumps(body, default=str)}


def _gzip(event: dict, r: dict) -> dict:
    """API Gateway HTTP APIs do not compress, so the function does: a trip plan is ~18 KB of JSON and
    ~3 KB gzipped, which matters on a weak mountain signal. Only when the client accepts gzip."""
    heads = {k.lower(): v for k, v in (event.get("headers") or {}).items()}
    if "gzip" not in heads.get("accept-encoding", "") or len(r["body"]) < 1024:
        return r
    import gzip
    return r | {"body": base64.b64encode(gzip.compress(r["body"].encode(), 6)).decode(), "isBase64Encoded": True,
                "headers": r["headers"] | {"content-encoding": "gzip", "vary": "accept-encoding"}}


def handler(event, _ctx=None):
    if event.get("warm"):           # the 5-minute warm-up schedule, not an HTTP request
        return warm()
    return _gzip(event, _handle(event))


WARM_BUDGET_S = 20


def warm():
    """Keep the demo fast: a 5-minute schedule calls this so a warm container already holds every demo plan.
    It builds plans in a fixed order until the time budget is spent; the next ping carries on from the cache."""
    t0, done = time.time(), []
    token = ARCHIVE_ONLY.set(True)
    try:
        jobs = [("winter-now", lambda: winter_now_view({}, {"demo": "1"}, {}))]
        for t in _json("trips.json")["trips"]:
            jobs.append((t["id"], lambda t=t: trip_plan({"id": t["id"]}, {"demo": "1"}, {})))
            if t["type"] in ("school_bus", "fog_drive"):
                jobs.append((t["id"] + "#recheck", lambda t=t: trip_plan({"id": t["id"]}, {"demo": "1", "phase": "recheck"}, {})))
        for name, job in jobs:
            if time.time() - t0 > WARM_BUDGET_S:
                break
            try:
                job()
                done.append(name)
            except Exception as e:  # a warm-up must never fail loudly
                done.append(f"{name}: {type(e).__name__}")
    finally:
        ARCHIVE_ONLY.reset(token)
    return {"warm": done, "seconds": round(time.time() - t0, 1)}


def _handle(event):
    fn = ROUTES.get(event.get("routeKey", ""))
    if fn is None:
        return _resp(404, {"error": "no such route"})
    body = event.get("body") or "{}"
    if event.get("isBase64Encoded"):
        body = base64.b64decode(body).decode()
    q = event.get("queryStringParameters") or {}
    try:
        b = json.loads(body)
    except ValueError as e:
        return _resp(400, {"error": f"bad JSON body ({e})"})
    demo = q.get("demo") == "1" or (isinstance(b, dict) and b.get("demo") is True)
    token = ARCHIVE_ONLY.set(demo)
    try:
        return _resp(200, fn(event.get("pathParameters") or {}, q, b))
    except ArchiveMissing as e:
        return _resp(503, {"error": str(e)})
    except KeyError as e:
        return _resp(404, {"error": f"not found: {e}"})
    except (ValueError, TypeError) as e:
        return _resp(400, {"error": str(e)})
    except OSError as e:  # upstream weather/airport service failed or rate-limited us
        return _resp(502, {"error": f"weather data source unavailable, try again shortly ({e})"})
    except Exception as e:  # never leak a stack trace; log it for CloudWatch
        import traceback
        traceback.print_exc()
        return _resp(500, {"error": f"internal error ({type(e).__name__})"})
    finally:
        ARCHIVE_ONLY.reset(token)


def evening_job(_event=None, _ctx=None):
    """EventBridge at 20:15 IST: outlook card for every site with a fog model, and a plan for every bus trip."""
    made = []
    for s in _json("sites.json")["sites"]:
        if s.get("station") and s.get("routes"):          # school sites only; trip start points get trip plans
            made.append(site_outlook({"id": s["id"]}, {}, {})["id"])
    return {"cards": made + _plan_trips("school_bus") + _plan_trips("fog_drive")}


def dawn_job(_event=None, _ctx=None):
    """EventBridge at 05:30 IST: re-plan bus trips with the latest airport observation (the dawn re-check)."""
    return {"cards": _plan_trips("school_bus") + _plan_trips("fog_drive")}


def _plan_trips(kind: str) -> list[str]:
    made = []
    for t in _json("trips.json")["trips"]:
        if t["type"] == kind:
            try:
                made.append(trip_plan({"id": t["id"]}, {}, {})["card"]["id"])
            except OSError:  # airport feed down: the site outlook above still runs
                pass
    return made
