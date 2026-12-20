"""Trip plans: every hour of the next day scored with its reason.

The lever is TIME, not route: the person already knows the road. For one trip
this module answers "when should we go, what do we watch, when must we be back?"
by running the existing engines once per candidate departure hour:

  * fog (school bus):  the evening outlook probability (fog.py) for the 5-12 am
    hours, reduced after 7 am by the historical fog-lift table. At the dawn
    re-check, a visibility already measured below the limit replaces the outlook.
  * ice (mountain):    ice.journey() for each departure hour: count of 200 m
    stretches with high caution / caution, and the shaded share.
  * snow (maternal):   cumulative forecast snowfall at the pass by arrival time
    against the road's (placeholder) closure threshold, in 3-hour steps.
  * dark:              minutes after sunset (or before sunrise) at either end.

Nothing here is a new model. Every number in a reason comes from those engines.
The scores only rank hours; they are not probabilities of harm.

Levels: "avoid" = a hazard signal at or above its alert line, "caution" = a weaker
signal or darkness, "go" = no signal from the engines for that hour. "go" never
means the trip has no risk; the card's limits say what the engines cannot see.
"""
from __future__ import annotations

from datetime import date, datetime, time, timedelta, timezone
from functools import lru_cache

import numpy as np

from . import ice, snow
from .sun import sun_position

IST = timezone(timedelta(hours=5, minutes=30))
RANK = {"go": 0, "caution": 1, "avoid": 2}
FOG_AVOID = 0.30     # the back-tested alert line (docs/ACCURACY.md)
FOG_CAUTION = 0.15   # half the alert line: a product choice, not back-tested
DARK_SCORE = 0.1     # darkness alone is a caution, never an avoid
SNOW_CAUTION = 1.4   # the "early" snowfall scenario in snow.closure_outlook (+40%)
SNOW_LOOKBACK_H = 48  # snow that fell in the last 2 days still blocks the pass


def _worst(levels):
    return max(levels, key=RANK.get, default="go")


# ---------------------------------------------------------------- daylight

@lru_cache(maxsize=256)
def sun_events(day: date, lat: float, lon: float) -> tuple[datetime | None, datetime | None]:
    """Sunrise and sunset (IST) for one day, scanning sun elevation every 2 minutes."""
    t0 = datetime.combine(day, time(), IST)
    rise = sset = None
    prev = sun_position(t0, lat, lon)[1]
    for k in range(1, 721):
        t = t0 + timedelta(minutes=2 * k)
        el = sun_position(t, lat, lon)[1]
        if prev <= -0.833 < el and rise is None:
            rise = t
        if prev > -0.833 >= el:
            sset = t
        prev = el
    return rise, sset


def dark_reason(depart: datetime, arrive: datetime, lat: float, lon: float, leg: str = "out") -> dict | None:
    """A 'dark' reason if either end of the leg is between sunset and sunrise (leg 'return' for the way back)."""
    r = _dark(depart, arrive, lat, lon)
    if r and leg == "return":
        r = r | {"code": "dark_return", "text": "Way back: " + r["text"][0].lower() + r["text"][1:]}
    return r


def _dark(depart: datetime, arrive: datetime, lat: float, lon: float) -> dict | None:
    lat, lon = round(lat, 2), round(lon, 2)
    for t in (arrive, depart):
        if sun_position(t, lat, lon)[1] > -0.833:
            continue
        rise, sset = sun_events(t.date(), lat, lon)
        if rise and t < rise:
            mins = int((rise - t).total_seconds() // 60)
            return {"code": "dark", "level": "caution", "score": DARK_SCORE, "minutes_before_sunrise": mins,
                    "text": f"Dark: {mins} min before sunrise"}
        mins = int((t - sset).total_seconds() // 60) if sset else None
        return {"code": "dark", "level": "caution", "score": DARK_SCORE, "minutes_after_sunset": mins,
                "text": f"Dark: {mins} min after sunset"}
    return None


# ---------------------------------------------------------------- fog

def _lift(clearing: dict | None, t: datetime) -> float:
    """Historical chance that fog present at 7:00 has lifted above the limit by time t."""
    if not clearing:
        return 0.0
    mins = (t.hour - 7) * 60 + t.minute
    if mins <= 0:
        return 0.0
    pts = sorted((int(k), v) for k, v in clearing["cleared_by_min"].items())
    xs, ys = [0] + [p[0] for p in pts], [0.0] + [p[1] for p in pts]
    return float(np.interp(mins, xs, ys))


def fog_reason(t: datetime, morning: date, outlook: dict | None, clearing: dict | None,
               observed: dict | None) -> dict:
    """Fog signal for a bus on the road at time t (the morning after the evening outlook)."""
    if outlook is None:
        return {"code": "fog", "level": "go", "score": 0.0, "probability": None,
                "text": "No fog forecast for this site; the 6 am board photo decides"}
    if t.date() != morning or not 5 <= t.hour < 12:
        if 12 <= t.hour < 20:
            return {"code": "fog", "level": "go", "score": 0.0, "probability": None, "covered": False,
                    "text": "Not covered: the fog outlook covers 5 am to noon only"}
        # Night: radiation fog forms at night, and the outlook does not cover it, so this is not a "go".
        return {"code": "fog", "level": "caution", "score": 0.2, "probability": None,
                "text": "Night: the fog outlook does not cover this hour"}
    base, src = outlook["probability"], "outlook"
    if observed and observed["below_limit"] and t >= datetime.fromisoformat(observed["at"]):
        base, src = 1.0, "measured"
    lift = _lift(clearing, t)
    p = round(base * (1 - lift), 2)
    level = "avoid" if p >= FOG_AVOID else "caution" if p >= FOG_CAUTION else "go"
    lead = (f"Fog measured below {outlook['limit_m']} m at {observed['at'][11:16]}" if src == "measured"
            else f"Fog below {outlook['limit_m']} m: {outlook['probability']:.0%} chance")
    tail = f"; lifts by then on {lift:.0%} of past mornings" if lift > 0 else ""
    return {"code": "fog", "level": level, "score": p, "probability": p, "outlook": outlook["probability"],
            "lift_chance": round(lift, 2), "source": src, "text": lead + tail}


# ---------------------------------------------------------------- ice

def ice_reason(j: dict) -> dict:
    n = max(1, len(j["segments"]))
    hi, ca = j["counts"]["high"], j["counts"]["caution"]
    level = "avoid" if hi else "caution" if ca else "go"
    text = (f"{hi} stretches likely icy, {ca} near freezing; {j['shaded_share']:.0%} in shade" if hi or ca
            else f"No ice signal on any stretch; {j['shaded_share']:.0%} in shade")
    return {"code": "ice", "level": level, "score": round((hi + 0.5 * ca) / n, 3), "high": hi, "caution": ca,
            "shaded_share": j["shaded_share"], "text": text}


def conditions(wx, when: datetime, surface_c: float | None = None) -> dict:
    """Weather at the hour, for the map haze and the screen effects (never for the score: that has its reasons).
    NaN from the source becomes None, so the client knows the value is unknown."""
    def v(var):
        try:
            x = wx.at(when.astimezone(timezone.utc), var)
        except Exception:
            return None
        return None if not np.isfinite(x) else round(x, 2)
    out = {"temp_c": v("temperature_2m"), "snow_cm_h": v("snowfall"), "precip_mm_h": v("precipitation"),
           "cloud_pct": v("cloud_cover"), "wind_ms": v("wind_speed_10m")}
    if surface_c is not None:
        out["surface_min_c"] = round(float(surface_c), 1)
    return out


def return_reason(rj: dict, leave: datetime) -> dict:
    """The drive back, scored like the way up (ice.journey in reverse at the time of leaving)."""
    r = ice_reason(rj)
    hi, ca = r["high"], r["caution"]
    text = (f"Way back from {leave:%H:%M}: {hi} stretches likely icy, {ca} near freezing" if hi or ca
            else f"Way back from {leave:%H:%M}: no ice signal")
    return r | {"code": "ice_return", "text": text, "leave": leave.isoformat()}


def _seg_string(j: dict) -> str:
    return "".join({"high": "H", "caution": "C"}.get(s["level"], "N") for s in j["segments"])


# ---------------------------------------------------------------- snow

def snow_reason(cum_cm: float, closure_cm: float) -> dict:
    share = cum_cm / closure_cm if closure_cm else 0.0
    closed = sum(1 for f in (1.4, 1.0, 0.6) if cum_cm * f >= closure_cm)
    level = "avoid" if share >= 1 else "caution" if share * SNOW_CAUTION >= 1 else "go"
    return {"code": "closure", "level": level, "score": round(min(1.0, share), 2), "snow_cm": round(cum_cm, 1),
            "closure_cm": closure_cm, "scenarios_closed": closed,
            "text": f"{cum_cm:.0f} cm of the {closure_cm:.0f} cm closure line by arrival (last 48 h and forecast); "
                    f"{closed} of 3 snowfall scenarios close the pass"}


# ---------------------------------------------------------------- hours, windows

def hour_row(depart: datetime, arrive: datetime, reasons: list[dict], segments: str | None = None) -> dict:
    reasons = [r for r in reasons if r]
    level = _worst(r["level"] for r in reasons)
    dark = [r for r in reasons if r["code"].startswith("dark")]
    score = round(min(1.0, max([r["score"] for r in reasons if r not in dark] or [0.0])
                      + max([r["score"] for r in dark] or [0.0])), 3)
    row = {"t": depart.isoformat(), "arrive": arrive.isoformat(), "score": score, "level": level, "reasons": reasons}
    # An hour an engine cannot see is "not covered", not "no signal": it is shown hatched and never recommended.
    if any(r.get("covered") is False for r in reasons) and level == "go":
        row["coverage"] = "not_covered"
    if segments is not None:
        row["segments"] = segments
    return row


def windows(hours: list[dict], step_h: float, fits, near: datetime | None = None) -> list[dict]:
    """Contiguous go/caution runs, ranked: fits the constraint, then best level, then score, then earliest.

    When no hour of a run fits the constraint and there is a target time (arrive by), the run's best hour is
    the one closest to that target and runs are ranked by that distance: the nearest workable alternative."""
    runs, cur = [], []
    for h in hours:
        if h["level"] == "avoid" or h.get("coverage") == "not_covered":
            if cur:
                runs.append(cur)
            cur = []
        else:
            cur.append(h)
    if cur:
        runs.append(cur)
    out = []
    for run in runs:
        ok = [h for h in run if fits(h)]
        gap = (lambda h: abs((datetime.fromisoformat(h["arrive"]) - near).total_seconds())) if near else None
        if ok or not near:
            best = min(ok or run, key=lambda h: (RANK[h["level"]], h["score"], h["t"]))
        else:
            best = min(run, key=lambda h: (gap(h), RANK[h["level"]], h["score"]))
        end = datetime.fromisoformat(run[-1]["t"]) + timedelta(hours=step_h)
        out.append({"start": run[0]["t"], "end": end.isoformat(), "best": best["t"], "level": best["level"],
                    "worst": _worst(h["level"] for h in run), "score": best["score"], "fits": bool(ok),
                    "reasons": best["reasons"], "_gap": gap(best) if gap and not ok else 0})
    out.sort(key=lambda w: (not w["fits"], w["_gap"], RANK[w["level"]], w["score"], w["start"]))
    for w in out:
        del w["_gap"]
    return out


# ---------------------------------------------------------------- the trip's own constraint

PURPOSES = ("school", "day_trip", "medical_move", "urgent_medical")
GROUPS = ("children", "general", "patient")
VEHICLES = ("bus", "car", "2-wheeler", "ambulance")
URGENT_WINDOW_H = 2   # an urgent medical trip leaves within this many hours, whatever the weather


def constrain(hours: list[dict], fits, step_h: float, trip: dict, stretches_named: list | None = None) -> dict:
    """Rank only the departures the person can actually make.

    Every hour is marked in_window. Windows and plan B come from in-window hours only, so an hour outside
    the window is never recommended. When every in-window hour is 'avoid', the plan says so
    (no_low_risk) and lists the ways to lower the risk in a fixed order instead of naming a 'least bad' hour.
    An urgent medical trip must go: it still gets the lowest-score departure, marked must_go."""
    for h in hours:
        h["in_window"] = bool(fits(h))
    inside = [h for h in hours if h["in_window"]]
    win = windows(inside, step_h, lambda h: True)
    out = {"windows": win, "plan_b": plan_b(inside, win[0]["best"] if win else None, lambda h: True,
                                            max(1, step_h)),
           "no_low_risk": False, "must_go": None, "options": []}
    if not inside:
        out["infeasible"] = "no_departure_in_window"   # e.g. the window is shorter than the travel time
        return out
    if win:
        return out
    out["no_low_risk"] = True
    if trip.get("purpose") == "urgent_medical":
        least = min(inside, key=lambda h: (h["score"], h["t"]))
        out["must_go"] = {"t": least["t"], "arrive": least["arrive"], "level": least["level"], "reasons": least["reasons"]}
    out["options"] = risk_options(hours, trip, stretches_named)
    return out


def risk_options(hours: list[dict], trip: dict, stretches_named: list | None) -> list[dict]:
    """Ways to lower the risk when nothing in the window is low-risk, in the order the person should consider them."""
    opts = []
    inside = [h["t"] for h in hours if h["in_window"]]
    ok = [h for h in hours if not h["in_window"] and h["level"] != "avoid" and h.get("coverage") != "not_covered"]
    # Moving the window later (a later school start, a later return) first; earlier only if nothing comes later.
    after = [h for h in ok if inside and h["t"] > max(inside)]
    before = [h for h in ok if inside and h["t"] < min(inside)]
    h = min(after, key=lambda h: h["t"]) if after else max(before, key=lambda h: h["t"]) if before else None
    if h:
        opts.append({"code": "shift_window", "t": h["t"], "arrive": h["arrive"], "level": h["level"]} | signal_until(hours, h["t"]))
    if stretches_named:
        opts.append({"code": "slow_named", "stretches": stretches_named[:4]})
    else:
        opts.append({"code": "slow_spacing"})
    kinds = {r["code"] for h in hours for r in h["reasons"]}
    if kinds & {"ice", "snow"}:
        opts.append({"code": "chains"})
    opts.append({"code": "convoy"})
    if trip.get("alt_road"):
        opts.append({"code": "alt_road", "road": trip["alt_road"]})
    if trip.get("purpose") != "urgent_medical":
        opts.append({"code": "dont_travel"})
    return opts


def signal_until(hours: list[dict], strong_end: str) -> dict:
    """One wording for 'when does it ease', used by the card, the options and the brief:
    "strong signal until <strong_end>, weaker signal until <weak_end>". When the hour after the weaker signal is
    one the engine does not cover, weak_end is that hour and outlook_ends is set: the signal is not gone, the
    outlook just stops."""
    later = [h for h in hours if h["t"] >= strong_end]
    for h in later:
        if h.get("coverage") == "not_covered":
            return {"strong_until": strong_end, "weak_until": h["t"], "outlook_ends": True}
        if h["level"] == "go":
            return {"strong_until": strong_end, "weak_until": h["t"], "outlook_ends": False}
    return {"strong_until": strong_end, "weak_until": None, "outlook_ends": False}


def plan_b(hours: list[dict], best: str | None, fits, min_gap_h: float = 1) -> str | None:
    """Second choice: the best other workable hour at least min_gap_h away from the best one."""
    if not best:
        return None
    b = datetime.fromisoformat(best)
    pool = [h for h in hours if h["level"] != "avoid" and h.get("coverage") != "not_covered"
            and abs((datetime.fromisoformat(h["t"]) - b).total_seconds()) >= min_gap_h * 3600]
    if not pool:
        return None
    return min(pool, key=lambda h: (not fits(h), RANK[h["level"]], h["score"],
                                    abs((datetime.fromisoformat(h["t"]) - b).total_seconds())))["t"]


def route_km(points: list) -> float:
    """Length of a lat/lon polyline in km (haversine)."""
    tot = 0.0
    for (a, b), (c, d) in zip(points, points[1:]):
        p1, p2, dl = np.radians(a), np.radians(c), np.radians(d - b)
        h = np.sin((p2 - p1) / 2) ** 2 + np.cos(p1) * np.cos(p2) * np.sin(dl / 2) ** 2
        tot += 2 * 6371 * np.arcsin(np.sqrt(h))
    return round(float(tot), 1)


def at_clock(ref: datetime, hhmm: str, after: bool = True) -> datetime:
    """The next time HH:MM occurs at or after ref (or the same day when after=False)."""
    h, m = (int(x) for x in hhmm.split(":"))
    t = ref.replace(hour=h, minute=m, second=0, microsecond=0)
    return t + timedelta(days=1) if after and t < ref else t


def stretches(levels_now: str, later: list[tuple[str, str]], km: list[float], seg_m: float = 200) -> list[dict]:
    """Group flagged 200 m stretches into km ranges, with the first later departure that clears each one."""
    out, i, n = [], 0, len(levels_now)
    while i < n:
        if levels_now[i] == "N":
            i += 1
            continue
        k = i
        while k + 1 < n and levels_now[k + 1] != "N":
            k += 1
        until = next((t for t, s in later if set(s[i:k + 1]) == {"N"}), None)
        out.append({"from_km": km[i], "to_km": round(km[k] + seg_m / 1000, 2),
                    "level": "high" if "H" in levels_now[i:k + 1] else "caution", "clears_for_departures_from": until})
        i = k + 1
    return out


# ---------------------------------------------------------------- per trip type

def fog_plan(trip: dict, site: dict, at: datetime, outlook: dict | None, clearing: dict | None,
             observed: dict | None, evening: date) -> dict:
    lat, lon = trip["route"][-1]
    travel = timedelta(minutes=trip.get("travel_minutes", 40))
    morning = evening + timedelta(days=1)
    start = at.replace(minute=0, second=0, microsecond=0) + timedelta(hours=1 if at.minute else 0)
    hours = []
    for k in range(24):
        d = start + timedelta(hours=k)
        a = d + travel
        # The whole journey, not only the departure: the fog at each 10-minute point of the drive.
        n = max(1, int(travel.total_seconds() // 600))
        pts = [d + travel * (i / n) for i in range(n + 1)]
        f = max((fog_reason(t, morning, outlook, clearing, observed) for t in pts), key=lambda r: r["score"])
        hours.append(hour_row(d, a, [f, dark_reason(d, a, lat, lon)]))
    c = trip.get("constraint", {})
    target = at_clock(start, c["arrive_by"]) if c.get("arrive_by") else None

    after = at_clock(start, c["leave_after"], after=True) if c.get("leave_after") else None

    def fits(h):
        a, d = datetime.fromisoformat(h["arrive"]), datetime.fromisoformat(h["t"])
        if trip.get("purpose") == "urgent_medical":
            return d <= start + timedelta(hours=URGENT_WINDOW_H)
        if after is not None and d < after:
            return False
        if target is None:
            return True
        return a <= target and d >= target - timedelta(hours=3)

    return {"hours": hours, "step_hours": 1, "target": target} | constrain(hours, fits, 1, trip)


def ice_plan(trip: dict, road: ice.Road, wx, at: datetime) -> dict:
    speed = trip.get("speed_kmh", 25)
    stay = timedelta(hours=trip.get("stay_hours", 2))
    c = trip.get("constraint", {})
    round_trip = bool(c.get("back_by")) or trip.get("round_trip", False)
    start = at.replace(minute=0, second=0, microsecond=0) + timedelta(hours=1 if at.minute else 0)
    lat, lon = float(road.lat.mean()), float(road.lon.mean())
    back = at_clock(start, c["back_by"]) if c.get("back_by") else None
    after = at_clock(start, c["leave_after"], after=True) if c.get("leave_after") else None
    hours, segs = [], []
    first = None
    for k in range(24):
        d = start + timedelta(hours=k)
        j = ice.journey(road, wx, d, speed)
        first = first or j
        a = datetime.fromisoformat(j["arrive"])
        s = _seg_string(j)
        segs.append((d.isoformat(), s))
        reasons = [ice_reason(j), dark_reason(d, a, lat, lon)]
        if round_trip:
            # The whole day, not only the way up: the drive back after the stay is scored the same way.
            rd = a + stay
            rj = ice.journey(road, wx, rd, speed, reverse=True)
            ra = datetime.fromisoformat(rj["arrive"])
            reasons += [return_reason(rj, rd), dark_reason(rd, ra, lat, lon, leg="return")]
            a_end = ra
        else:
            a_end = a
        cold = min((x["surface_c"] for x in j["segments"]), default=None)
        hours.append(hour_row(d, a, reasons, s) | {"back": a_end.isoformat(), "wx": conditions(wx, d, cold)})
    travel = datetime.fromisoformat(first["arrive"]) - datetime.fromisoformat(first["depart"])

    def fits(h):
        d = datetime.fromisoformat(h["t"])
        if after is not None and d < after:
            return False
        if back is None:
            return True
        return datetime.fromisoformat(h["back"]) <= back

    con = constrain(hours, fits, 1, trip)
    win = con["windows"]
    best_t = None
    if win:  # refine the best departure inside the top window to 30 minutes with the existing ranking
        w = win[0]
        lo = max(datetime.fromisoformat(w["start"]), start)
        hi = datetime.fromisoformat(w["end"]) - timedelta(hours=1)
        if back is not None:
            hi = min(hi, back - stay - 2 * travel)
        bd = ice.best_departure(road, wx, lo, max(lo, hi), step_min=30, speed_kmh=speed)
        best_t = bd["best"]["depart"]
        w["best"] = best_t
    route = [[s["lat"], s["lon"], s["km"]] for s in first["segments"]]
    km = [s["km"] for s in first["segments"]]
    out = {"hours": hours, "step_hours": 1, "route": route, "travel_minutes": int(travel.total_seconds() // 60)} | con
    out["plan_b"] = plan_b([h for h in hours if h["in_window"]], best_t, lambda h: True) if best_t else con["plan_b"]
    if best_t:
        bj = ice.journey(road, wx, datetime.fromisoformat(best_t), speed)
        bs = _seg_string(bj)
        ref = bs if set(bs) != {"N"} else segs[0][1]
        later = [(t, s) for t, s in segs if t > (best_t if ref is bs else segs[0][0])]
        out["stretches"] = stretches(ref, later, km)
        out["stretches_for"] = best_t if ref is bs else segs[0][0]
        out["best_journey"] = {"depart": bj["depart"], "arrive": bj["arrive"], "counts": bj["counts"],
                               "shaded_share": bj["shaded_share"], "water": bj["water"], "segments": bs}
        # Latest return: reverse journeys after the stay, hourly, until ice comes back.
        t = datetime.fromisoformat(bj["arrive"]) + stay
        t = t.replace(minute=0, second=0, microsecond=0) + timedelta(hours=1 if t.minute else 0)
        last_ok, returns = None, None
        for _ in range(8):
            rj = ice.journey(road, wx, t, speed, reverse=True)
            if rj["counts"]["high"] or sun_position(datetime.fromisoformat(rj["arrive"]), lat, lon)[1] <= 0:
                returns = {"t": t.isoformat(), "high": rj["counts"]["high"], "caution": rj["counts"]["caution"]}
                break
            last_ok = {"t": t.isoformat(), "caution": rj["counts"]["caution"], "arrive": rj["arrive"]}
            t += timedelta(hours=1)
        out["return"] = {"leave_by": last_ok["t"] if last_ok else None, "last_ok": last_ok, "ice_returns": returns,
                         "back_by": back.isoformat() if back else None}
    out["target"] = back
    return out


def snow_plan(trip: dict, road: snow.AccessRoad, wx, at: datetime, deadline: date | None) -> dict:
    lat, lon = trip["route"][0]
    case = trip["case"]
    travel = timedelta(hours=case["travel_hours"])
    # Snow already on the pass counts too: accumulate from 48 h before the plan (the archive and the forecast
    # both include the past 2 days), not only what is still to fall.
    since = at.astimezone(timezone.utc) - timedelta(hours=SNOW_LOOKBACK_H)
    times = [t for t in wx.time if t >= since]
    vals = np.nan_to_num(np.array([v for t, v in zip(wx.time, wx.data["snowfall"]) if t >= since]))
    start = at.replace(minute=0, second=0, microsecond=0) + timedelta(hours=1 if at.minute else 0)
    hours = []
    for k in range(24):
        d = start + timedelta(hours=3 * k)
        a = d + travel
        cum = float(sum(v for t, v in zip(times, vals) if t <= a.astimezone(timezone.utc)))
        if times and a.astimezone(timezone.utc) > times[-1]:
            break  # beyond the forecast: do not extrapolate
        hours.append(hour_row(d, a, [snow_reason(cum, road.closure_cm), dark_reason(d, a, lat, lon)])
                     | {"wx": conditions(wx, a)})

    def fits(h):
        if trip.get("purpose") == "urgent_medical":
            return datetime.fromisoformat(h["t"]) <= start + timedelta(hours=URGENT_WINDOW_H)
        return deadline is None or datetime.fromisoformat(h["arrive"]).date() <= deadline

    return {"hours": hours, "step_hours": 3} | constrain(hours, fits, 3, trip)
