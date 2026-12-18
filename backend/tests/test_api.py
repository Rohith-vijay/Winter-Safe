import base64
import io
import json
import os

import numpy as np
from PIL import Image

HERE = os.path.dirname(__file__)
os.environ["WX_FIXTURE"] = os.path.join(HERE, "fixtures", "shimla_openmeteo.json")
os.environ["AI_DISABLED"] = "1"
os.environ.pop("TABLE_NAME", None)

from winter_safe import api, visibility  # noqa: E402


def call(route, path=None, query=None, body=None):
    r = api.handler({"routeKey": route, "pathParameters": path, "queryStringParameters": query,
                     "body": json.dumps(body) if body is not None else None})
    return r["statusCode"], json.loads(r["body"])


def png_b64(arr):
    buf = io.BytesIO()
    Image.fromarray(np.clip(arr, 0, 255).astype("uint8")).save(buf, "PNG")
    return base64.b64encode(buf.getvalue()).decode()


def scene(V):
    rng = np.random.default_rng(0)
    img = np.full((300, 1000), 200.0)
    boards = []
    for i, d in enumerate((10, 20, 35, 50, 75)):
        x = 60 + i * 180
        c = 0.8 * np.exp(-visibility.K * d / V) if V else 0.8
        img[100:200, x:x + 60] = 200 * (1 - c)
        boards.append({"distance_m": d, "box": [x, 100, x + 60, 200], "background": [x + 70, 100, x + 130, 200]})
    return img + rng.normal(0, 3, img.shape), boards


def test_roads_and_plan():
    code, roads = call("GET /roads")
    assert code == 200 and roads[0]["id"] == "dhalli-theog"
    code, plan = call("GET /roads/{id}/plan", {"id": "dhalli-theog"}, {"date": "2026-12-18"})
    assert code == 200 and plan["card"]["needs_approval"]


def test_school_flow_calibrate_read_approve():
    clear, boards = scene(None)
    code, _ = call("POST /sites/{id}/calibrate", {"id": "klu-vijayawada"}, None,
                   {"image_b64": png_b64(clear), "boards": boards})
    assert code == 200
    code, card = call("POST /sites/{id}/reading", {"id": "klu-vijayawada"}, None, {"image_b64": png_b64(scene(40)[0])})
    assert code == 200 and card["action"] in ("hold", "hold_long")
    code, done = call("POST /cards/{id}/approve", {"id": card["id"]}, None, {"approved_by": "transport in-charge"})
    assert code == 200 and done["status"] == "approved"
    # the decision log must show the approval, not the original proposal
    code, log = call("GET /cards")
    logged = next(c for c in log if c["id"] == card["id"])
    assert logged["status"] == "approved" and logged["approved_by"] == "transport in-charge"


def test_snow_plan_and_case_close():
    code, plan = call("GET /snow/plan")
    assert code == 200 and plan["cases"]
    code, row = call("PATCH /snow/cases/{id}", {"id": "G-001"}, None, {"status": "arrived"})
    assert code == 200 and row["status"] == "arrived"
    code, bad = call("PATCH /snow/cases/{id}", {"id": "G-001"}, None, {"status": "nope"})
    assert code == 400


def test_unknown_route():
    assert call("GET /nope")[0] == 404


def test_approve_sends_the_reviewed_draft():
    from winter_safe import store
    code, plan = call("GET /roads/{id}/plan", {"id": "dhalli-theog"}, {"date": "2026-12-18"})
    cid = plan["card"]["id"]
    code, draft = call("POST /cards/{id}/explain", {"id": cid}, None, {"audience": "family", "lang": "hi"})
    assert code == 200
    # Pretend the reviewed draft differs from what a fresh wording would give: approval must send the reviewed one.
    store.put(f"card#{cid}", "draft#family#hi", draft | {"message": "reviewed text"})
    code, done = call("POST /cards/{id}/approve", {"id": cid}, None, {"audience": "family", "lang": "hi", "approved_by": "t"})
    assert code == 200 and done["sent_message"]["message"] == "reviewed text"


def test_large_responses_are_gzipped_when_accepted():
    import base64, gzip, json as _json
    from winter_safe.api import handler
    ev = {"routeKey": "GET /trips", "pathParameters": {}, "queryStringParameters": {}}
    plain = handler(ev)
    assert "isBase64Encoded" not in plain  # no header, no compression
    z = handler(ev | {"headers": {"Accept-Encoding": "gzip, br"}})
    assert len(plain["body"]) >= 1024  # the trip list is large enough to be compressed
    assert z["isBase64Encoded"] and z["headers"]["content-encoding"] == "gzip"
    assert _json.loads(gzip.decompress(base64.b64decode(z["body"]))) == _json.loads(plain["body"])
