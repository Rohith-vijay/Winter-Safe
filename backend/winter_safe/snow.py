"""Snow closure planning for expectant mothers in snowbound villages.

The gap this fills (from Kashmir's own reporting): health departments already
make line lists of high-risk pregnancies before winter. What fails is the step
between the list and the move: nobody re-ranks the list when a snow forecast
arrives, and a case is easy to mark "advised" without the woman ever arriving.

So this module:
  1. Estimates, per access road, the first day cumulative forecast snowfall at
     the road's highest point passes that road's closure threshold.
  2. Ranks cases by how soon they must move: due window vs closure day, risk,
     and travel time.
  3. Keeps a case open until arrival is confirmed.

Closure thresholds are per-road configuration, set with local officials. The
defaults in data/snow_roads.json are placeholders and are labelled as such.
No real patient data is used anywhere in this project.
"""
from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime, timedelta

import numpy as np

from .weather import Hourly

# Snowfall (cm) at the pass that most often closes the road. Placeholder until confirmed locally.
DEFAULT_CLOSURE_CM = 30.0
STATUSES = ("listed", "contacted", "transport_booked", "moving", "arrived")


@dataclass
class AccessRoad:
    id: str
    name: str
    pass_lat: float
    pass_lon: float
    pass_elev_m: float
    closure_cm: float = DEFAULT_CLOSURE_CM
    threshold_confirmed: bool = False
    typical_closure_days: int = 7


def closure_outlook(road: AccessRoad, wx: Hourly, now: datetime) -> dict:
    """First day the cumulative forecast snowfall reaches the closure threshold (with a range)."""
    times = [t for t in wx.time if t >= now]
    snow = np.array([v for t, v in zip(wx.time, wx.data["snowfall"]) if t >= now])
    snow = np.nan_to_num(snow)
    # Forecast snowfall is uncertain; give a range by scaling +/-40% (typical spread of model snowfall).
    out = {}
    for label, factor in (("early", 1.4), ("expected", 1.0), ("late", 0.6)):
        cum = np.cumsum(snow * factor)
        hit = np.argmax(cum >= road.closure_cm) if (cum >= road.closure_cm).any() else None
        out[label] = None if hit is None else times[hit].date().isoformat()
    total = float(snow.sum())
    return {"road": road.id, "name": road.name, "forecast_snow_cm": round(total, 1),
            "closure_cm": road.closure_cm, "threshold_confirmed": road.threshold_confirmed,
            "closure_day": out, "horizon_days": round(len(times) / 24, 1)}


@dataclass
class Case:
    id: str                 # code only, never a name
    village: str
    road_id: str
    due_from: date
    due_to: date
    high_risk: bool
    travel_hours: float
    status: str = "listed"


def priority(case: Case, outlook: dict, today: date) -> dict:
    """How urgent is moving this case, given the closure outlook for her road?"""
    if case.status == "arrived":
        return {"case": case.id, "urgency": "done", "move_by": None, "why": "arrival confirmed",
                "status": case.status, "open": False}
    early = outlook["closure_day"]["early"]
    close_day = date.fromisoformat(early) if early else None
    reopen_after = (close_day + timedelta(days=7)) if close_day else None
    # Due window overlaps the time the road may be shut -> she must be out before it closes.
    trapped = close_day is not None and case.due_from <= (reopen_after or close_day) and case.due_to >= close_day
    days_to_due = (case.due_from - today).days
    if trapped:
        move_by = close_day - timedelta(days=1 + int(np.ceil(case.travel_hours / 8)))
        urgency = "now" if move_by <= today + timedelta(days=1) else "this_week" if move_by <= today + timedelta(days=7) else "planned"
        why = f"due window overlaps a possible closure from {close_day.day} {close_day:%b}"
    elif case.high_risk and days_to_due <= 30:
        move_by, urgency, why = case.due_from - timedelta(days=14), "this_week", "high risk and due within 30 days"
    else:
        move_by, urgency, why = None, "watch", "no closure in the forecast window overlaps her due window"
    if urgency in ("now", "this_week") and case.high_risk:
        why += "; high risk"
    return {"case": case.id, "urgency": urgency, "move_by": move_by.isoformat() if move_by else None,
            "why": why, "status": case.status, "open": case.status != "arrived"}


def rank(cases: list[Case], outlooks: dict[str, dict], today: date) -> list[dict]:
    order = {"now": 0, "this_week": 1, "planned": 2, "watch": 3, "done": 4}
    rows = [priority(c, outlooks[c.road_id], today) | {"village": c.village, "high_risk": c.high_risk}
            for c in cases]
    return sorted(rows, key=lambda r: (order[r["urgency"]], r["move_by"] or "9999", not r["high_risk"]))
