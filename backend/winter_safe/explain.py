"""AI explanation layer (Amazon Bedrock), with hard limits.

What the AI does: turns a decision card into a short message a parent, driver
or ASHA worker understands, in their language, and a one-paragraph reason for
the person approving.

What it must not do: change the decision, invent numbers, or reassure. We
enforce that in code, not just in the prompt:
  * every number in the AI text must already appear in the card's facts;
  * banned words ("safe", "clear", "no risk" ...) reject the output;
  * any failure falls back to a fixed template, so the system works with AI off.
"""
from __future__ import annotations

import json
import os
import re

from .decisions import BANNED

LANGS = {"en": "English", "hi": "Hindi", "te": "Telugu", "ur": "Urdu", "pa": "Punjabi"}
MODEL_ID = os.environ.get("BEDROCK_MODEL_ID", "apac.amazon.nova-lite-v1:0")

SYSTEM = (
    "You write short safety messages for a winter hazard decision tool. Use ONLY the facts given. "
    "Do not add numbers, places or advice that are not in the facts. Never say or imply that conditions "
    "are safe, clear or risk-free. Keep the proposed action exactly as given. "
    "Reply with JSON only: {\"reason\": <2 sentences in English for the person approving>, "
    "\"message\": <message for the audience in the requested language, under 60 words>}."
)

BANNED_LOCAL = {"hi": ["सुरक्षित"], "te": ["సురక్షిత"], "ur": ["محفوظ"], "pa": ["ਸੁਰੱਖਿਅਤ"]}


def template(card: dict) -> dict:
    return {"reason": card["headline"] + ". " + (card["facts"][0] if card["facts"] else ""),
            "message": card["headline"] + ". " + " ".join(card["facts"][-1:]), "source": "template"}


def _numbers(text: str) -> set[str]:
    return set(re.findall(r"\d+(?:\.\d+)?", text))


def validate(card: dict, out: dict, lang: str) -> bool:
    allowed = _numbers(" ".join([card["headline"], *card["facts"]]))
    for key in ("reason", "message"):
        text = str(out.get(key, ""))
        if not text:
            return False
        low = text.lower()
        if any(b in low for b in BANNED) or any(b in text for b in BANNED_LOCAL.get(lang, [])):
            return False
        # Western digits only; a number the facts don't contain means the model invented it.
        if not _numbers(text) <= allowed:
            return False
    return True


def explain(card: dict, audience: str = "parents", lang: str = "en", client=None) -> dict:
    if os.environ.get("AI_DISABLED") == "1" or lang not in LANGS:
        return template(card)
    try:
        if client is None:
            import boto3
            client = boto3.client("bedrock-runtime")
        prompt = json.dumps({"audience": audience, "language": LANGS[lang], "proposed_action": card["action"],
                             "headline": card["headline"], "facts": card["facts"], "limits": card["limits"]},
                            ensure_ascii=False)
        r = client.converse(modelId=MODEL_ID, system=[{"text": SYSTEM}],
                            messages=[{"role": "user", "content": [{"text": prompt}]}],
                            inferenceConfig={"maxTokens": 400, "temperature": 0.2})
        text = r["output"]["message"]["content"][0]["text"]
        out = json.loads(text[text.find("{"): text.rfind("}") + 1])
        if validate(card, out, lang):
            return {"reason": out["reason"], "message": out["message"], "source": "bedrock", "model": MODEL_ID}
    except Exception as e:  # network, permissions, bad JSON: never block a safety decision on AI
        return template(card) | {"ai_error": type(e).__name__}
    return template(card) | {"ai_rejected": True}
