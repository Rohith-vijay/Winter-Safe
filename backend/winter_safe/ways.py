"""'Ways to go': transport options for a trip at a chosen time, each with a Winter Risk Index.

Winter Risk Index (0-100, higher = more exposure to the winter hazards on this route at that time):
    index = 100 * (1 - exp(-K * (exposure * mode_factor + addon)))      K = 1.5
The curve rises steeply at first and flattens near the top but never reaches 100, so a two-wheeler is always
scored above a car in the same hour (a plain cap at 100 used to make them tie in the worst hours).
where `exposure` is the engine's own score for that departure hour (0..1, the same score the hour strip
shows) and the mode factor and addons are JUDGEMENT, NOT MEASURED. A low index is never called safe.
"""
from __future__ import annotations

import json
import math
import os
from datetime import datetime

# Judgement, not measured. Shown in the panel and docs/ACCURACY.md.
MODE = {
    "car": {"factor": 1.0, "why": "your own driving on the whole route"},
    "bus": {"factor": 0.8, "why": "professional driver and a larger vehicle, same road and same hour"},
    "two_wheeler": {"factor": 1.5, "why": "rider exposed to cold, wet and low visibility; no crumple zone"},
    "train": {"factor": 0.15, "why": "almost no road exposure; only the trip to and from the stations"},
}
TWO_WHEELER_DARK_ADDON = 0.15     # judgement: riding in the dark or fog adds exposure beyond the hour score
INDEX_K = 1.5                     # judgement: how fast the index rises; car at the worst hour (exposure 1) is 78

DATA = os.path.join(os.path.dirname(__file__), "..", "data")


def timetable() -> dict:
    with open(os.path.join(DATA, "timetables.json"), encoding="utf-8") as f:
        return json.load(f)


def _hour_at(plan: dict, when: datetime) -> dict | None:
    rows = plan["hours"]
    step = plan.get("step_hours", 1) * 3600
    for h in rows:
        t = datetime.fromisoformat(h["t"])
        if t <= when < datetime.fromtimestamp(t.timestamp() + step, t.tzinfo):
            return h
    return None


def _hazard_words(h: dict) -> str:
    main = h["reasons"][0] if h.get("reasons") else None
    return main["text"] if main else "no reason given"


def index(exposure: float, mode: str, addon: float = 0.0) -> int:
    raw = max(0.0, exposure) * MODE[mode]["factor"] + addon
    return int(round(100 * (1 - math.exp(-INDEX_K * raw))))


def options(trip: dict, plan: dict, when: datetime) -> dict:
    tt = timetable()["trips"].get(trip["id"])
    if not tt:
        return {"trip": trip["id"], "options": [], "note": "No transport options are listed for this trip."}
    h = _hour_at(plan, when) or plan["hours"][0]
    t0 = datetime.fromisoformat(h["t"])
    exp = float(h.get("score", 0))
    dark = any(r["code"].startswith("dark") for r in h["reasons"])
    fog = next((r for r in h["reasons"] if r["code"] == "fog"), None)
    rf = trip.get("road_features")
    out = []
    for mode in tt["modes"]:
        if mode == "train":
            for s in tt.get("train", []):
                dep = t0.replace(hour=int(s["dep"][:2]), minute=int(s["dep"][3:]))
                sh = _hour_at(plan, dep) or h
                sf = next((r for r in sh["reasons"] if r["code"] == "fog"), None)
                why = f"{s['from']} {s['dep']} to {s['to']} {s['arr']}: low road exposure"
                if sf and (sf.get("probability") or 0) >= 0.3:
                    why += f"; fog chance {sf['probability']:.0%} at that hour, so delays are possible: check live status"
                out.append({"mode": "train", "label": s["name"], "depart": dep.isoformat(), "arrive_hm": s["arr"],
                            "index": index(float(sh.get("score", 0)), "train"), "reason": why,
                            "times_verified": True, "source": s["source"], "note": s["note"]})
            continue
        addon = TWO_WHEELER_DARK_ADDON if mode == "two_wheeler" and (dark or (fog and (fog.get("probability") or 0) >= 0.3)) else 0.0
        why = f"{_hazard_words(h)}; {MODE[mode]['why']}"
        if mode == "two_wheeler" and dark:
            why += "; part of the ride is in the dark"
        if rf and mode in ("car", "two_wheeler", "bus"):
            why += f"; lighting unknown on {rf['lit_unknown_share']:.0%} of the road (not tagged in OpenStreetMap)"
        o = {"mode": mode, "label": {"car": "Own car", "bus": f"{tt['bus']['operator']} bus", "two_wheeler": "Two-wheeler"}[mode],
             "depart": h["t"], "arrive": h.get("arrive"), "index": index(exp, mode, addon), "reason": why}
        if mode == "bus":
            o |= {"times_verified": False, "note": tt["bus"]["note"]}
        out.append(o)
    out.sort(key=lambda o: o["index"])
    if h.get("coverage") == "not_covered":           # the index would read 0, which is not "no risk": withhold it
        for o in out:
            if o["mode"] != "train":
                o["index"] = None
                o["reason"] = "Not covered: the fog outlook does not cover this hour, so no index is given"
    return {"trip": trip["id"], "at": h["t"], "coverage": h.get("coverage", "covered"), "options": out, "not_shown": tt.get("not_shown"),
            "judgement": {"mode": {k: v["factor"] for k, v in MODE.items()}, "two_wheeler_dark_addon": TWO_WHEELER_DARK_ADDON, "index_k": INDEX_K,
                          "label": "judgement, not measured"},
            "about": "Winter Risk Index: 0-100, higher means more exposure to the winter hazards on this route at that time. "
                     "It is not a probability of a crash; even a low number means some exposure, so keep the usual winter care."}
