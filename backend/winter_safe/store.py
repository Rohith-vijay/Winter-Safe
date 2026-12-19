"""Storage: one DynamoDB table (pk, sk), or an in-memory dict when running locally.

Items may carry `expires_at` (epoch seconds). DynamoDB's TTL deletes them, but only lazily (up to
days later), so reads here also drop expired items: a 2-hour hazard report stays 2 hours everywhere."""
from __future__ import annotations

import json
import os
import time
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


def incr(pk: str, sk: str, expires_at: int) -> int:
    """Atomically add 1 to a counter and return the new value (DynamoDB ADD; safe across Lambda instances)."""
    t = _table()
    if t is None:
        row = _live(_MEM.get((pk, sk))) or {"pk": pk, "sk": sk, "n": 0}
        row = row | {"n": int(row["n"]) + 1, "expires_at": expires_at}
        _MEM[(pk, sk)] = row
        return row["n"]
    r = t.update_item(Key={"pk": pk, "sk": sk}, UpdateExpression="ADD n :one SET expires_at = :e",
                      ExpressionAttributeValues={":one": 1, ":e": expires_at}, ReturnValues="UPDATED_NEW")
    return int(r["Attributes"]["n"])


def _live(row: dict | None) -> dict | None:
    if row is None:
        return None
    exp = row.get("expires_at")
    return None if exp is not None and float(exp) < time.time() else row


def get(pk: str, sk: str) -> dict | None:
    t = _table()
    if t is None:
        return _live(_MEM.get((pk, sk)))
    r = t.get_item(Key={"pk": pk, "sk": sk}).get("Item")
    return _live(_from_ddb(r)) if r else None


def query(pk: str, prefix: str = "") -> list[dict]:
    t = _table()
    if t is None:
        return [v for (p, s), v in sorted(_MEM.items()) if p == pk and s.startswith(prefix) and _live(v)]
    from boto3.dynamodb.conditions import Key
    cond = Key("pk").eq(pk) & Key("sk").begins_with(prefix) if prefix else Key("pk").eq(pk)
    rows, kw = [], {"KeyConditionExpression": cond}
    while True:  # follow pagination: a long decision log is more than one 1 MB page
        r = t.query(**kw)
        rows += [x for x in (_from_ddb(i) for i in r["Items"]) if _live(x)]
        if "LastEvaluatedKey" not in r:
            return rows
        kw["ExclusiveStartKey"] = r["LastEvaluatedKey"]
