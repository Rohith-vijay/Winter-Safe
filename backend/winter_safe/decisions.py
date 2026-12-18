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
             f"Recent wet weather: {journey['water']['precip_48h_mm']} mm rain and "
             f"{journey['water']['snowfall_48h_cm']} cm snow in 48 h."]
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
