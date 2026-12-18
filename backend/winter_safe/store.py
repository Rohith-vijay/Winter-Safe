"""Storage: one DynamoDB table (pk, sk), or an in-memory dict when running locally."""
from __future__ import annotations

import json
import os
from decimal import Decimal

_MEM: dict[tuple[str, str], dict] = {}


def _table():
    name = os.environ.get("TABLE_NAME")
    if not name:
        return None
    import boto3
    return boto3.resource("dynamodb").Table(name)


def _to_ddb(obj):
    return json.loads(json.dumps(obj, default=str), parse_float=Decimal)


def _from_ddb(obj):
    return json.loads(json.dumps(obj, default=lambda d: float(d) if isinstance(d, Decimal) else str(d)))


def put(pk: str, sk: str, item: dict) -> dict:
    row = {"pk": pk, "sk": sk, **item}
    t = _table()
    if t is None:
        _MEM[(pk, sk)] = json.loads(json.dumps(row, default=str))
    else:
        t.put_item(Item=_to_ddb(row))
    return row


def get(pk: str, sk: str) -> dict | None:
    t = _table()
    if t is None:
        return _MEM.get((pk, sk))
    r = t.get_item(Key={"pk": pk, "sk": sk}).get("Item")
    return _from_ddb(r) if r else None


def query(pk: str, prefix: str = "") -> list[dict]:
    t = _table()
    if t is None:
        return [v for (p, s), v in sorted(_MEM.items()) if p == pk and s.startswith(prefix)]
    from boto3.dynamodb.conditions import Key
    cond = Key("pk").eq(pk) & Key("sk").begins_with(prefix) if prefix else Key("pk").eq(pk)
    return [_from_ddb(i) for i in t.query(KeyConditionExpression=cond)["Items"]]
