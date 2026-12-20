"""'Ask Winter Safe': the engine chooses; AI only reads the words and words the answer, inside hard limits."""
import json
import os

os.environ["AI_DISABLED"] = "1"

from winter_safe import advisor, api  # noqa: E402


def ask(trip, body):
    r = api.handler({"routeKey": "POST /trips/{id}/advise", "pathParameters": {"id": trip},
                     "queryStringParameters": {"demo": "1"}, "body": json.dumps(body)})
    assert r["statusCode"] == 200, r["body"]
    return json.loads(r["body"])


def test_keywords_read_mode_people_and_times():
    s = advisor.parse_keywords("I ride my scooter with my daughter and must reach school by 8:15 am, can leave after 6:30")
    assert s["mode"] == "two_wheeler" and s["with"] == ["child"]
    assert s["arrive_by"] == "08:15" and s["leave_after"] == "06:30"
    h = advisor.parse_keywords("बस से दादी के साथ जाना है")
    assert h["mode"] == "bus" and "elderly" in h["with"]


def test_clean_drops_anything_outside_the_schema():
    out = advisor.clean({"mode": "helicopter", "with": ["child", "dog"], "arrive_by": "25:00", "leave_after": "07:30", "extra": 1})
    assert out == {"mode": None, "with": ["child"], "arrive_by": None, "leave_after": "07:30"}


def test_advice_picks_the_lowest_index_inside_the_window():
    a = ask("shimla-theog-day", {"text": "family car, leave after 7:00, with kids"})
    assert a["situation"]["mode"] == "car" and a["situation"]["with"] == ["child"]
    assert a["best"]["index"] == min(o["index"] for o in a["options"])
    assert a["best"]["depart"][11:16] >= "07:00"
    assert a["care"] and a["message"]["source"] == "template"
    assert all(b not in a["message"]["text"].lower() for b in ("safe", "clear", "no risk", "guarantee"))


def test_two_wheeler_is_compared_with_the_alternatives():
    a = ask("shimla-theog-day", {"text": "on my bike"})
    assert a["yours"]["mode"] == "two_wheeler"
    assert a["best"]["index"] <= a["yours"]["index"]
    b = ask("delhi-agra-dawn", {"text": "on my bike"})             # no two-wheeler listed there: it says so
    assert b["yours"] is None and any("not among" in f for f in b["facts"])


def test_an_impossible_window_says_so():
    a = ask("lko-bus-3", {"text": "", "situation": {"arrive_by": "00:05"}})
    assert a["window_empty"] and a["best"] is None


class FakeAI:
    """Pretends to be Bedrock: returns a fixed reply for each call."""
    def __init__(self, *replies):
        self.replies = list(replies)

    def converse(self, **_kw):
        return {"output": {"message": {"content": [{"text": self.replies.pop(0)}]}}}


def test_ai_cannot_override_clear_words_or_invent_numbers():
    s = advisor.understand("by car, reach by 9:00", FakeAI('{"mode": "train", "with": ["child"], "arrive_by": "06:00"}'))
    assert s["mode"] == "car" and s["arrive_by"] == "09:00"      # the person's words win
    assert s["with"] == ["child"]                                 # the AI may fill a gap, inside the schema
    adv = {"facts": ["Lowest Winter Risk Index in your window: Own car leaving 12:30, index 12."], "care": []}
    bad = advisor.word(adv, "en", FakeAI('{"text": "Leave at 12:30; it will be 99% fine."}'))
    assert bad["source"] == "template" and bad.get("ai_rejected")
    unsafe = advisor.word(adv, "en", FakeAI('{"text": "Leaving at 12:30 is safe."}'))
    assert unsafe["source"] == "template"
    good = advisor.word(adv, "en", FakeAI('{"text": "Take the car at 12:30: its index is 12, the lowest in your window."}'))
    assert good["source"] == "bedrock"


def test_trips_without_a_timetable_use_their_own_vehicle():
    a = ask("lko-bus-3", {"text": "kids on the school bus, must reach by 8:00"})
    assert a["best"]["label"] == "The school bus" and a["best"]["arrive"][11:16] <= "08:00"


def test_hindi_word_order_and_scooty():
    s = advisor.parse_keywords("स्कूटी से, बच्चों के साथ, 8:00 तक पहुँचना, 6:30 के बाद निकलें")
    assert s == {"mode": "two_wheeler", "with": ["child"], "arrive_by": "08:00", "leave_after": "06:30", "source": "keywords"}
