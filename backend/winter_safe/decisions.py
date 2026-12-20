"""Decision cards: the one shape every part of Winter Safe produces.

All three problems end the same way: a named person must decide, before a
deadline, whether to GO, WAIT or MOVE because of fog, ice or snow at one place.
A card holds that proposal, the facts behind it, how sure we are, and what the
model cannot see. A person always approves; nothing is sent without that.

Wording rule enforced here and in explain.py: never "safe", "clear" or
"ice-free". The system lowers uncertainty; it does not certify conditions.
"""
from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone

BANNED = ("safe", "ice-free", "no risk", "guarantee", "all clear", "road is clear")


def _card(profile: str, action: str, headline: str, facts: list[str], confidence: str,
          limits: str, data: dict, deadline: str | None = None) -> dict:
    for text in [headline, *facts]:
        low = text.lower()
        assert not any(b in low for b in BANNED), f"banned wording in card: {text}"
    return {"id": uuid.uuid4().hex[:12], "profile": profile, "action": action, "headline": headline,
            "facts": facts, "confidence": confidence, "limits": limits, "deadline": deadline,
            "needs_approval": True, "status": "proposed", "created": datetime.now(timezone.utc).isoformat(),
            "data": data}


# ---------------------------------------------------------------- school bus (fog)
FOG_NEAR_KM = 50   # beyond this from the trained airport, fog confidence is capped at low (round 2 rule)

def school_evening(site: dict, outlook: dict | None) -> dict:
    limit = site["limit_m"]
    if outlook is None:
        return _card("school_bus", "check_at_6", f"No fog forecast for {site['name']}; take the 6 am board photo",
                     ["The fog model has no trained airport near this site.",
                      "The morning board photo still measures visibility on site."],
                     "n/a", "Forecast unavailable here; the morning measurement decides.", {"outlook": None})
    p = outlook["probability"]
    if outlook["limit_m"] != limit:
        limit = outlook["limit_m"]  # report the threshold the model was trained for, not the site's
    tr = outlook.get("track_record") or {}
    alert_at = tr.get("alert_at", 0.30)
    record = (f"Track record: over {tr.get('mornings', '?')} past test mornings, warning at {alert_at:.0%} or more "
              f"caught {tr.get('caught', '?')} of {tr.get('fog_mornings', '?')} fog mornings, with "
              f"{tr.get('false_alarms', '?')} false alarms.")
    if p >= alert_at:
        return _card("school_bus", "warn", f"Fog below {limit} m is likely tomorrow morning ({p:.0%})",
                     [f"Chance of visibility under {outlook['limit_m']} m between 5 and 10 am: {p:.0%}.", record,
                      "Proposed: tell drivers and parents tonight that buses may start late; decide at 6 am."],
                     "medium", "Evening forecast from airport observations; fog varies along routes.",
                     {"outlook": outlook})
    return _card("school_bus", "normal", f"Fog below {limit} m looks unlikely tomorrow ({p:.0%})",
                 [f"Chance of visibility under {outlook['limit_m']} m between 5 and 10 am: {p:.0%}.", record,
                  "Still take the 6 am board photo; local fog can form without warning."],
                 "medium", "Evening forecast from airport observations; fog varies along routes.",
                 {"outlook": outlook})


def school_morning(site: dict, reading: dict, clearing: dict | None, now: datetime) -> dict:
    """reading: output of visibility.estimate(). Uses the cautious (lower) end of the range."""
    limit = site["limit_m"]
    lo, hi = reading["range_m"]
    vis = reading["visibility_m"]
    shown = f"about {vis} m (range {lo}-{hi} m)" if vis is not None else f"below {reading['below_m']} m"
    facts = [f"Measured visibility at the gate: {shown}.", f"Your limit for running buses: {limit} m."]
    data = {"reading": reading, "clearing": clearing}
    limits = "One photo at one point; fog can be thicker on parts of the route."
    if lo >= limit:
        return _card("school_bus", "release", f"Visibility is above your {limit} m limit", facts +
                     ["Proposed: run buses on time with fog lights and lower speed."], "high", limits, data)
    if vis is not None and vis >= limit:
        return _card("school_bus", "recheck", "Visibility is near your limit; check again in 15 minutes", facts +
                     ["The measurement range dips below your limit, so one more photo is proposed."],
                     "low", limits, data, deadline=(now + timedelta(minutes=15)).isoformat())
    delay, chance = None, None
    if clearing:
        for minutes, pr in clearing["cleared_by_min"].items():
            if pr >= 0.5:
                delay, chance = int(minutes), pr
                break
    if delay is None:
        extra = ("On past mornings with fog this thick at 7 am, it lifted above "
                 f"{clearing['limit_m']} m within 3 hours on fewer than half of them." if clearing else
                 "No fog history for this site.")
        return _card("school_bus", "hold_long", "Fog is below your limit and usually lasts; consider a late start or closure",
                     facts + [extra, "Proposed: hold buses and recheck every 15 minutes."], "medium", limits, data,
                     deadline=(now + timedelta(minutes=15)).isoformat())
    return _card("school_bus", "hold", f"Hold buses; fog is below your {limit} m limit", facts +
                 [f"On past mornings like this, visibility rose above {clearing['limit_m']} m within {delay} "
                  f"minutes about {chance:.0%} of the time ({clearing['mornings']} mornings).",
                  f"Proposed: delay departure {delay} minutes and recheck with a new photo."], "medium", limits, data,
                 deadline=(now + timedelta(minutes=delay)).isoformat())


# ---------------------------------------------------------------- mountain road (ice)

def mountain(road_name: str, plan: dict, journey: dict) -> dict:
    best = plan["best"]
    t = datetime.fromisoformat(best["depart"])
    facts = [f"Leaving at {t:%H:%M}: {best['high']} stretches of 200 m with high ice caution, "
             f"{best['caution']} with caution; {best['shaded_share']:.0%} of the road in shade on arrival.",
             wet_words(journey["water"])]
    worst = max(plan["options"], key=lambda o: (o["high"], o["caution"]))
    if worst["high"] > best["high"]:
        w = datetime.fromisoformat(worst["depart"])
        facts.append(f"Leaving at {w:%H:%M} instead would mean {worst['high']} high-caution stretches.")
    limits = journey["limits"]
    if best["high"] > 0:
        return _card("mountain_drive", "drive_with_care", f"Every departure today crosses likely ice; best is {t:%H:%M}",
                     facts + ["Proposed: carry chains, drive slowly through the marked bends, or postpone."],
                     "low", limits, {"plan": plan, "journey": journey})
    return _card("mountain_drive", "depart_at", f"Leave at {t:%H:%M} for the fewest cold, shaded stretches",
                 facts + ["Proposed: depart then and arrive before sunset; slow down at marked bends."],
                 "medium", limits, {"plan": plan, "journey": journey})


# ---------------------------------------------------------------- snowbound villages (snow)

def maternal(region: str, ranked: list[dict], outlooks: dict) -> dict:
    now_n = sum(1 for r in ranked if r["urgency"] == "now")
    week_n = sum(1 for r in ranked if r["urgency"] == "this_week")
    open_n = sum(1 for r in ranked if r.get("open"))
    roads = [f"{o['name']}: {o['forecast_snow_cm']} cm forecast; closure possible from "
             f"{o['closure_day']['early'] or 'beyond forecast'}"
             + ("" if o["threshold_confirmed"] else " (closure threshold not yet confirmed locally)")
             for o in outlooks.values()]
    action = "move_now" if now_n else "plan_moves" if week_n else "watch"
    head = (f"{now_n} cases should move in the next 2 days" if now_n else
            f"{week_n} cases should move this week" if week_n else "No case must move yet")
    return _card("maternal_move", action, head, roads + [f"{open_n} cases still open until arrival is confirmed."],
                 "medium", "Snow forecasts beyond 3 days are uncertain; closure thresholds come from local officials.",
                 {"cases": ranked, "outlooks": outlooks})


# ---------------------------------------------------------------- trip plans (one card per trip)

def _hm(iso: str | None) -> str:
    return datetime.fromisoformat(iso).strftime("%H:%M") if iso else "none"


def _dm(iso: str | None, fallback: str = "after the forecast period") -> str:
    """'2026-01-23' or a full timestamp -> '23 Jan'."""
    return datetime.fromisoformat(iso).strftime("%d %b").lstrip("0") if iso else fallback


NO_LOW_RISK = "No low-risk option in your window"


def wet_words(w: dict) -> str:
    """Open-Meteo precipitation already includes the water in the snow, so the two are not added up."""
    mm = round(float(w["precip_48h_mm"]))
    cm = float(w.get("snowfall_48h_cm") or 0)
    return f"Recent wet weather: {mm} mm of precipitation in 48 h" + (f", including {cm:g} cm of snow." if cm > 0 else ".")


def signal_words(o: dict) -> str:
    """'Strong signal until 10:00, weaker signal until 12:00': the one wording used everywhere."""
    s = f"strong signal until {_hm(o['strong_until'])}" if o.get("strong_until") else ""
    if o.get("weak_until"):
        s += f", weaker signal until {_hm(o['weak_until'])}" + (", when the outlook stops" if o.get("outlook_ends") else "")
    return s


def option_lines(options: list[dict], trip: dict) -> list[str]:
    """The risk-lowering choices, in order, as card facts. No option is called good or low-risk."""
    out = []
    for o in options:
        c = o["code"]
        if c == "shift_window":
            out.append("Change the window: " + signal_words(o) + f"; leaving {_dm(o['t'])} {_hm(o['t'])} arrives {_hm(o['arrive'])}"
                       + (" (school could start later)" if trip.get("purpose") == "school" else "") + ".")
        elif c == "slow_named":
            names = ", ".join(f"km {x['from_km']:.1f}-{x['to_km']:.1f}" for x in o["stretches"] if "from_km" in x)
            out.append(f"Slow down and keep a long gap on the marked stretches{': ' + names if names else ''}.")
        elif c == "slow_spacing":
            out.append("Drive slower than usual and keep a long gap to the vehicle ahead on the whole route.")
        elif c == "chains":
            out.append("Carry chains and fit them before the shaded bends.")
        elif c == "convoy":
            out.append("Travel with a second vehicle (convoy), with phones charged.")
        elif c == "alt_road":
            out.append(f"Use the other road: {o['road']}.")
        elif c == "dont_travel":
            out.append("Or do not travel in this window.")
    return out


def trip_bus(trip: dict, site: dict, plan: dict, outlook: dict | None, observed: dict | None) -> dict:
    win = plan["windows"]
    arrive_by = trip.get("constraint", {}).get("arrive_by")
    data = {"trip": trip["id"], "windows": win[:3], "observed": observed}
    limits = "Evening forecast from airport observations; fog varies along the route. Hours are scored, not certified."
    school = trip.get("purpose") == "school"
    prof = trip.get("type", "school_bus")
    conf = "medium"
    far = trip.get("station_km")
    extra = []
    if far is not None and far > FOG_NEAR_KM:
        conf = "low"
        extra.append(f"Confidence is low: most of this route is {far:.0f} km or more from the airport the fog model was trained at.")
        limits += f" Most of this route is far from the trained airport, so confidence is capped at low."
    rf = trip.get("road_features")
    if rf:
        extra.append(f"{rf['name']}: divided highway on {rf['divided_share']:.0%} of its length (OpenStreetMap); "
                     f"lighting is unknown on {rf['lit_unknown_share']:.0%} because it is not tagged.")
    run = f"the {arrive_by} run" if school else "the drive"
    if outlook is None:
        return school_evening(site, None) | {"data": data}
    p, limit = outlook["probability"], outlook["limit_m"]
    first_ok = win[0] if win else None
    shift = next((o for o in plan.get("options", []) if o["code"] == "shift_window"), None)
    shift_row = next((h for h in plan["hours"] if shift and h["t"] == shift["t"]), None)
    if first_ok is None and shift_row:
        first_ok = {"best": shift_row["t"], "reasons": shift_row["reasons"]}
    fr = first_ok["reasons"][0] if first_ok else {}
    if first_ok and fr.get("probability") is not None:
        later = (f"From {_hm(first_ok['best'])} the fog chance falls to {fr['probability']:.0%}: fog this thick "
                 f"lifted by then on {fr['lift_chance']:.0%} of past mornings.")
    elif first_ok:
        later = f"The next hour without a strong fog signal is {_hm(first_ok['best'])}, after the hours the outlook covers."
    else:
        later = "No hour in the next 24 h is free of a fog signal."
    if observed and observed["below_limit"]:
        return _card(prof, "hold", f"Fog measured below {limit} m at {observed['at'][11:16]}; hold {trip['name']}",
                     [f"Airport visibility at {observed['at'][11:16]}: {observed['vis_m']} m; your limit is {limit} m.",
                      f"Last evening's outlook gave {p:.0%}.", later,
                      f"{NO_LOW_RISK} (arrive by {arrive_by}).",
                      f"Proposed: hold {run}"
                      + ((f"; if the school can start later, leave at {_hm(shift['t'])}" if school else f"; leave at {_hm(shift['t'])} instead")
                         if shift else "; set a new time at the next check") + "."]
                     + option_lines([o for o in plan.get("options", []) if o["code"] not in ("shift_window", "dont_travel")], trip)
                     + extra, conf, limits, data)
    fit = win[0] if win and win[0]["fits"] and win[0]["level"] == "go" else None
    if fit:
        return _card(prof, "normal", f"Fog below {limit} m looks unlikely before {arrive_by} ({p:.0%})",
                     [f"Chance of visibility under {limit} m between 5 and 10 am: {p:.0%}.", later,
                      f"Proposed: {'run on time' if school else 'keep the plan'}; recheck at 5:30 am."] + extra, conf, limits, data)
    tell = (f"tell parents and drivers tonight that {trip['name']} may start late" if school
            else "plan to leave later than usual and tell the people waiting for you")
    return _card(prof, "warn", f"Fog below {limit} m is likely before the {arrive_by} arrival ({p:.0%})",
                 [f"Chance of visibility under {limit} m between 5 and 10 am: {p:.0%}.", later,
                  f"Proposed: {tell}; recheck at 5:30 am."]
                 + ([f"{NO_LOW_RISK} (arrive by {arrive_by})."] if plan.get("no_low_risk") else []) + extra,
                 conf, limits, data)


def trip_mountain(trip: dict, plan: dict) -> dict:
    bj = plan.get("best_journey")
    data = {"trip": trip["id"], "windows": plan["windows"][:3], "return": plan.get("return")}
    limits = ("Estimates road surface temperature from terrain shade and forecast weather. It does not detect ice. "
              "A stretch without a signal is not proven free of ice.")
    if not bj:
        back = trip.get("constraint", {}).get("back_by")
        return _card("mountain_drive", "drive_with_care", NO_LOW_RISK,
                     [f"Every departure that gets you back by {back} crosses stretches the model flags as likely icy, "
                      "on the way up or on the way back." if back else
                      "Every departure in the next 24 h crosses stretches the model flags as likely icy."]
                     + option_lines(plan.get("options", []), trip),
                     "low", limits, data)
    first = plan["hours"][0]["reasons"][0]
    facts = [f"Leaving at {_hm(bj['depart'])}: {bj['counts']['high']} stretches of 200 m likely icy, "
             f"{bj['counts']['caution']} near freezing; {bj['shaded_share']:.0%} in shade.",
             f"Leaving at {_hm(plan['hours'][0]['t'])} instead: {first.get('high', 0)} likely icy stretches."]
    ret = plan.get("return") or {}
    if ret.get("leave_by"):
        tail = (f"; from {_hm(ret['ice_returns']['t'])} the model flags {ret['ice_returns']['high']} likely icy stretches "
                "on the way down") if ret.get("ice_returns") else ""
        facts.append(f"Start back from {trip.get('destination', 'the far end')} by {_hm(ret['leave_by'])}{tail}.")
    w = bj["water"]
    facts.append(wet_words(w))
    if bj["counts"]["high"]:
        return _card("mountain_drive", "drive_with_care", f"Every departure crosses likely ice; best is {_hm(bj['depart'])}",
                     facts + ["Proposed: carry chains, drive slowly through the marked bends, or postpone."],
                     "low", limits, data)
    return _card("mountain_drive", "depart_at", f"Leave at {_hm(bj['depart'])} for the fewest cold, shaded stretches",
                 facts + ["Proposed: leave then, slow down at the marked bends, and start back on time."],
                 "medium", limits, data)


def trip_snow(trip: dict, plan: dict, pri: dict, outlook: dict) -> dict:
    case = trip["case"]
    cd = outlook["closure_day"]
    data = {"trip": trip["id"], "windows": plan["windows"][:3], "priority": pri, "outlook": outlook}
    facts = [f"{outlook['name']}: {outlook['forecast_snow_cm']} cm of snow forecast; closure possible from "
             f"{_dm(cd['early'])} (expected {_dm(cd['expected'])})"
             + ("" if outlook["threshold_confirmed"] else "; closure line not yet confirmed locally") + ".",
             f"Case {case['id']} (synthetic): due window starts {_dm(pri.get('due_from'))}; travel takes about "
             f"{case['travel_hours']} h."]
    win = plan["windows"]
    if plan.get("must_go"):
        m = plan["must_go"]
        facts.append(f"{NO_LOW_RISK}. This trip cannot wait: the lowest-risk departure in the next hours is "
                     f"{_dm(m['t'])} {_hm(m['t'])}; " + "; ".join(r["text"] for r in m["reasons"]) + ".")
    elif plan.get("no_low_risk"):
        facts += [f"{NO_LOW_RISK} before the deadline."] + option_lines(plan.get("options", []), trip)
    if win:
        facts.append(f"Travel window before the pass may close: {_dm(win[0]['start'])} {_hm(win[0]['start'])} "
                     f"to {_dm(win[0]['end'])} {_hm(win[0]['end'])}.")
    action = {"now": "move_now", "this_week": "plan_moves"}.get(pri["urgency"], "watch")
    head = {"move_now": f"Move case {case['id']} by {_dm(pri['move_by'])}, before the pass may close",
            "plan_moves": f"Plan the move for case {case['id']} by {_dm(pri['move_by'])}",
            "watch": f"No closure overlaps case {case['id']}'s due window yet"}[action]
    return _card("maternal_move", action, head, facts + [f"Why: {pri['why']}."], "medium",
                 "Snow forecasts beyond 3 days are uncertain; the closure line is a placeholder until set with local officials.",
                 data)


# ---------------------------------------------------------------- live reports and overdue checks

KIND_TEXT = {"fog": "dense fog", "skid": "a skid or ice", "closure": "a road closure"}
PROFILE = {"school_bus": "school_bus", "fog_drive": "fog_drive", "mountain_drive": "mountain_drive", "maternal_move": "maternal_move"}


def report_hold(trip: dict, report: dict, where: dict) -> dict:
    confirmed = report["state"] == "confirmed"
    t = datetime.fromisoformat(report["created"])
    facts = [f"Report of {KIND_TEXT[report['kind']]} at {t:%H:%M}, {int(where['dist_m'])} m from the route "
             f"near km {where['km']:.1f}.",
             ("Confirmed by a second report or by the person in charge." if confirmed else
              "Unconfirmed: one report so far. It is confirmed by a second report within 1 km and 1 h, "
              "or by the person in charge."),
             "Reports expire 2 hours after they are made.",
             "Proposed: hold the next departure and check with someone on the road by phone."]
    return _card(PROFILE[trip["type"]], "hold",
                 f"Hold {trip['name']}: {KIND_TEXT[report['kind']]} reported on the route"
                 + ("" if confirmed else " (unconfirmed)"),
                 facts, "medium" if confirmed else "low",
                 "Reports come from people on the road and are not verified by Winter Safe.",
                 {"trip": trip["id"], "report": report["id"], "where": where})


def overdue(trip: dict, journey: dict) -> dict:
    loc = journey.get("last_location")
    where = (f"Last known location {loc['lat']:.5f}, {loc['lon']:.5f} at "
             f"{datetime.fromisoformat(loc['at']):%H:%M}." if loc else "No location was shared after the start.")
    return _card(PROFILE[trip["type"]], "overdue", f"{trip['name']}: arrival not confirmed",
                 [f"Started at {datetime.fromisoformat(journey['started_at']):%H:%M}; expected by "
                  f"{datetime.fromisoformat(journey['expected_at']):%H:%M}; checked at "
                  f"{datetime.fromisoformat(journey['check_at']):%H:%M}.", where,
                  "Proposed: call the driver or the family now; if there is no answer, call 112."],
                 "medium", "The check only knows that arrival was not confirmed in the app.",
                 {"trip": trip["id"], "journey": journey["id"]})
