"""'Ask Winter Safe': a plan fitted to the traveller's own situation.

The person writes their situation in their own words ("scooter, with my daughter, must reach school by 8").
Three steps, and only the first and last may use AI:

  1. understand: turn the words into a few fields (how they travel, who is with them, the latest arrival,
     the earliest start). Bedrock may read the words, but its answer is kept only where it fits the fixed
     schema; a keyword parser does the same job when AI is off, capped or wrong.
  2. decide: the engine (not the AI) scores every departure in that window, for every way to go listed for
     the trip, with the same Winter Risk Index as 'Ways to go'. Lowest index wins; ties go to the earlier
     departure.
  3. word: Bedrock may turn the result into two or three plain sentences. Every number in its text must
     already be in the result, and banned words reject it; otherwise the template text is used.

The AI never changes the choice, the window or any number.
"""
from __future__ import annotations

import json
import os
import re
from datetime import datetime

from . import ways
from .decisions import BANNED

MODES = tuple(ways.MODE)                     # car, bus, two_wheeler, train
WITH = ("child", "elderly", "pregnant", "patient")

# keyword parser: English and common Hindi words. Order matters: the first match wins.
_MODE_WORDS = [
    ("two_wheeler", r"\b(scooty|scooter|bike|motorbike|motorcycle|two[- ]?wheeler|activa|splendor|स्कूटी|स्कूटर|बाइक|मोटरसाइकिल)(?=$|[\s,.;!?])"),
    ("train", r"\b(train|rail|railway|metro|ट्रेन|रेल)\b"),
    ("bus", r"\b(bus|roadways|hrtc|upsrtc|बस)\b"),
    ("car", r"\b(car|taxi|cab|drive|driving|suv|कार|गाड़ी|टैक्सी)\b"),
]
_WITH_WORDS = {
    "child": r"\b(child|children|kid|kids|son|daughter|baby|infant|toddler|बच्च|बेटा|बेटी)",
    "elderly": r"\b(elderly|old|grand(?:ma|pa|mother|father)|parents?|senior|बुज़ुर्ग|बुजुर्ग|दादा|दादी|नाना|नानी)",
    "pregnant": r"\b(pregnant|pregnancy|expecting|delivery|गर्भवती|प्रसव)",
    "patient": r"\b(patient|sick|ill|hospital|dialysis|wheelchair|मरीज़|मरीज|बीमार|अस्पताल)",
}
_TIME = r"(\d{1,2})(?::|\.)?(\d{2})?\s*(am|pm|बजे)?"


def _hm(h: str, m: str | None, ap: str | None) -> str | None:
    hh, mm = int(h), int(m or 0)
    if ap == "pm" and hh < 12:
        hh += 12
    if ap == "am" and hh == 12:
        hh = 0
    return f"{hh:02d}:{mm:02d}" if 0 <= hh < 24 and 0 <= mm < 60 else None


SCHOOL_BUFFER_MIN = 15    # judgement: be at the gate this many minutes before school starts
_DEV_DIGITS = str.maketrans("०१२३४५६७८९", "0123456789")


def _minus(hm: str, minutes: int) -> str:
    h, m = map(int, hm.split(":"))
    t = (h * 60 + m - minutes) % (24 * 60)
    return f"{t // 60:02d}:{t % 60:02d}"


def parse_keywords(text: str) -> dict:
    low = text.lower().translate(_DEV_DIGITS)
    mode = next((m for m, rx in _MODE_WORDS if re.search(rx, low)), None)
    with_ = [k for k, rx in _WITH_WORDS.items() if re.search(rx, low)]
    arrive = leave = school = None
    # "school starts at 8:00", "school begins 8", "स्कूल 8 बजे": the bus must arrive a little before the bell
    m = (re.search(r"(?:school|class(?:es)?|college|assembly)\s+(?:starts?|begins?|opens?|is at|at)\s+(?:at\s+)?" + _TIME, low)
         or re.search(r"(?:स्कूल|विद्यालय)\D{0,12}?" + _TIME + r"(?:\s*बजे)?", low))
    if m:
        school = _hm(*m.groups())
        arrive = _minus(school, SCHOOL_BUFFER_MIN) if school else None
    m = None if arrive else re.search(r"(?:by|before|reach(?:\s+\w+)?\s+(?:by|at)|arrive(?:\s+by)?|latest)\s+" + _TIME, low)
    if m:
        arrive = _hm(*m.groups())
    m = re.search(r"(?:after|from|earliest|not before|leave at|start at|leave after)\s+" + _TIME, low)
    if m:
        leave = _hm(*m.groups())
    # Hindi word order puts the time first: "8:00 तक पहुँचना", "6:30 के बाद निकलें"
    m = re.search(_TIME + r"\s*तक", low)
    if m and not arrive:
        arrive = _hm(*m.groups())
    m = re.search(_TIME + r"\s*के बाद", low)
    if m and not leave:
        leave = _hm(*m.groups())
    out = {"mode": mode, "with": with_, "arrive_by": arrive, "leave_after": leave, "source": "keywords"}
    if school:
        out["school_start"] = school
    return out


def clean(raw: dict) -> dict:
    """Keep only fields that fit the schema: anything else the AI says is dropped."""
    out = {"mode": None, "with": [], "arrive_by": None, "leave_after": None}
    if raw.get("mode") in MODES:
        out["mode"] = raw["mode"]
    if isinstance(raw.get("with"), list):
        out["with"] = [w for w in raw["with"] if w in WITH]
    for k in ("arrive_by", "leave_after"):
        v = raw.get(k)
        if isinstance(v, str) and re.fullmatch(r"([01]\d|2[0-3]):[0-5]\d", v):
            out[k] = v
    return out


UNDERSTAND = (
    "Extract the traveller's situation from their words. Reply with JSON only: "
    '{"mode": one of "car","bus","two_wheeler","train" or null, "with": list from "child","elderly","pregnant","patient", '
    '"arrive_by": "HH:MM" 24-hour or null, "leave_after": "HH:MM" 24-hour or null}. '
    "Use null when the words do not say. Do not guess."
)
WORD = (
    "You explain a winter travel recommendation in plain words. Use ONLY the facts given; add no numbers, places or "
    "advice. Never say or imply the trip is safe, clear or risk-free. Keep the chosen time and way of travel exactly "
    'as given. Reply with JSON only: {"text": <2 or 3 short sentences in the requested language>}.'
)


def _ask(client, system: str, payload: dict, max_tokens: int = 300) -> dict:
    r = client.converse(modelId=os.environ.get("BEDROCK_MODEL_ID", "apac.amazon.nova-lite-v1:0"),
                        system=[{"text": system}],
                        messages=[{"role": "user", "content": [{"text": json.dumps(payload, ensure_ascii=False)}]}],
                        inferenceConfig={"maxTokens": max_tokens, "temperature": 0})
    text = r["output"]["message"]["content"][0]["text"]
    return json.loads(text[text.find("{"): text.rfind("}") + 1])


def understand(text: str, client=None) -> dict:
    kw = parse_keywords(text)
    if client is None:
        return kw
    try:
        ai = clean(_ask(client, UNDERSTAND, {"words": text[:500]}, 150))
    except Exception:
        return kw
    # the AI fills only what the keywords missed, so a clear word in the text is never overridden
    merged = {k: kw[k] or ai[k] for k in ("mode", "with", "arrive_by", "leave_after")}
    return merged | {"source": "bedrock" if merged != {k: kw[k] for k in merged} else "keywords"}


def _fits(h: dict, s: dict, day: datetime) -> bool:
    t = datetime.fromisoformat(h["t"])
    if s.get("leave_after"):
        hh, mm = map(int, s["leave_after"].split(":"))
        if t < t.replace(hour=hh, minute=mm):
            return False
    if s.get("arrive_by") and h.get("arrive"):
        hh, mm = map(int, s["arrive_by"].split(":"))
        a = datetime.fromisoformat(h["arrive"])
        if a > t.replace(hour=hh, minute=mm) or a.date() != t.date():
            return False
    return True


OWN = {"school_bus": ("bus", "The school bus"), "fog_drive": ("car", "Own car"),
       "mountain_drive": ("car", "Own car"), "maternal_move": ("car", "The planned vehicle")}


def _own_vehicle(trip: dict, h: dict) -> dict:
    """No timetable for this trip: score the trip's own vehicle from the same hour score."""
    mode, label = OWN.get(trip.get("type"), ("car", "Own car"))
    main = h["reasons"][0]["text"] if h.get("reasons") else "no reason given"
    return {"mode": mode, "label": label, "depart": h["t"], "arrive": h.get("arrive"),
            "index": ways.index(float(h.get("score", 0)), mode), "reason": f"{main}; {ways.MODE[mode]['why']}"}


CARE = {   # judgement, shown as care notes only; they never change a score
    "child": "With a child: carry a warm layer and water, and agree a pick-up point if plans change.",
    "elderly": "With an elderly traveller: keep the cabin warm and plan a stop; cold and long waits are harder on them.",
    "pregnant": "Pregnant traveller: keep the ASHA worker or doctor informed and carry the hospital card.",
    "patient": "Travelling with a patient: carry their documents and medicines, and save the nearest hospital's number.",
}


def advise(trip: dict, plan: dict, s: dict) -> dict:
    # The trip's own constraint always applies (in_window); the person's words can only narrow it.
    # An hour the engines do not cover is never a candidate: "not covered" is not "no risk".
    hours = [h for h in plan["hours"] if h.get("in_window") is not False and h.get("coverage") != "not_covered"
             and _fits(h, s, datetime.fromisoformat(plan["hours"][0]["t"]))]
    if not hours:
        return {"situation": s, "best": None, "options": [], "care": [CARE[w] for w in s.get("with", [])],
                "facts": ["No scored departure fits both the trip's own window and yours."], "window_empty": True}
    rows = []
    for h in hours:
        res = ways.options(trip, plan, datetime.fromisoformat(h["t"]))
        opts = res["options"] or [_own_vehicle(trip, h)]
        for o in opts:
            if o["mode"] == "train" and o.get("depart"):          # trains run at their own times
                d = datetime.fromisoformat(o["depart"])
                if not _fits({"t": o["depart"], "arrive": None}, s, d):
                    continue
            if o["index"] is None:
                continue
            rows.append(o | {"level": h["level"], "hour": h["t"]})
    if not rows:
        return {"situation": s, "best": None, "options": [], "care": [CARE[w] for w in s.get("with", [])],
                "facts": ["No way to go is listed for this trip."], "window_empty": True}
    # one row per (mode, departure): trains can appear under several hours
    seen, uniq = set(), []
    for r in rows:
        k = (r["mode"], r.get("label"), r["depart"])
        if k not in seen:
            seen.add(k)
            uniq.append(r)
    uniq.sort(key=lambda r: (r["index"], r["depart"]))
    care = [CARE[w] for w in s.get("with", [])]
    by_mode = {}
    for r in uniq:
        by_mode.setdefault(r["mode"], r)
    # Like the plan itself, never name a "least bad" road departure when every one that fits is 'avoid'.
    if all(r["level"] == "avoid" and r["mode"] != "train" for r in uniq):
        return {"situation": s, "best": None, "yours": None, "worst": None, "no_low_risk": True,
                "options": sorted(by_mode.values(), key=lambda r: r["index"]), "care": care,
                "facts": ["No low-risk option in your window: every departure that fits is flagged 'avoid'.",
                          "The plan's Best windows panel lists the ways to lower the risk, in order."],
                "about": "Winter Risk Index: higher means more exposure to the winter hazards on this route at that time. "
                         "It is judgement, not measured, and even a low number means some exposure."}
    best = uniq[0]
    yours = None
    if s.get("mode"):
        mine = [r for r in uniq if r["mode"] == s["mode"]]
        yours = mine[0] if mine else None
    worst = max((r for r in uniq if r["mode"] == (s.get("mode") or best["mode"])), key=lambda r: r["index"], default=None)
    hm = lambda iso: iso[11:16]
    facts = [f"Lowest Winter Risk Index in your window: {best['label']} leaving {hm(best['depart'])}, index {best['index']}."]
    if yours and yours is not best:
        facts.append(f"Your usual way ({yours['label']}) is lowest leaving {hm(yours['depart'])}, index {yours['index']}.")
    if s.get("mode") and not yours:
        name = {"two_wheeler": "A two-wheeler", "car": "A car", "bus": "A bus", "train": "A train"}[s["mode"]]
        facts.append(f"{name} is not among the ways to go listed for this trip.")
    if worst and worst["index"] > best["index"]:
        facts.append(f"Highest for {worst['label']} is leaving {hm(worst['depart'])}, index {worst['index']}.")
    return {"situation": s, "best": best, "yours": yours, "worst": worst,
            "options": sorted(by_mode.values(), key=lambda r: r["index"]),
            "care": [CARE[w] for w in s.get("with", [])], "facts": facts,
            "about": "Winter Risk Index: higher means more exposure to the winter hazards on this route at that time. "
                     "It is judgement, not measured, and even a low number means some exposure."}


def _numbers(text: str) -> set[float]:
    """Numbers as values, so '07:00' and '7:00' count as the same."""
    return {float(x) for x in re.findall(r"\d+(?:\.\d+)?", text)}


def word(advice: dict, lang: str = "en", client=None) -> dict:
    template = " ".join(advice["facts"])
    if client is None or advice.get("window_empty") or advice.get("no_low_risk"):
        return {"text": template, "source": "template"}
    try:
        out = _ask(client, WORD, {"language": {"en": "English", "hi": "Hindi"}.get(lang, "English"),
                                  "facts": advice["facts"], "care": advice["care"]})
        text = str(out.get("text", "")).strip()
        allowed = _numbers(" ".join(advice["facts"] + advice["care"]))
        ok = text and not any(b in text.lower() for b in BANNED) and "सुरक्षित" not in text and _numbers(text) <= allowed
        if ok:
            return {"text": text, "source": "bedrock"}
        return {"text": template, "source": "template", "ai_rejected": True}
    except Exception as e:
        return {"text": template, "source": "template", "ai_error": type(e).__name__}
