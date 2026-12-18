"""Run the API locally without AWS: python local_server.py  (http://localhost:8000)

Turns plain HTTP requests into the same event shape API Gateway sends, so the
code path is identical to production. Storage is in memory; set AI_DISABLED=1
if you have no AWS credentials for Bedrock.
"""
import base64
import json
import re
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qsl, urlparse

from winter_safe.api import ROUTES, handler

PATTERNS = []
for key in ROUTES:
    method, path = key.split(" ", 1)
    rx = "^" + re.sub(r"\{(\w+)\}", r"(?P<\1>[^/]+)", path) + "$"
    PATTERNS.append((method, re.compile(rx), key))


class H(BaseHTTPRequestHandler):
    def _cors(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET,POST,PATCH,OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "content-type")

    def do_OPTIONS(self):
        self.send_response(204)
        self._cors()
        self.end_headers()

    def _go(self):
        u = urlparse(self.path)
        n = int(self.headers.get("content-length") or 0)
        body = self.rfile.read(n).decode() if n else None
        for method, rx, key in PATTERNS:
            m = rx.match(u.path)
            if method == self.command and m:
                r = handler({"routeKey": key, "pathParameters": m.groupdict(),
                             "queryStringParameters": dict(parse_qsl(u.query)), "body": body,
                             "headers": {"accept-encoding": self.headers.get("accept-encoding", "")}})
                break
        else:
            r = {"statusCode": 404, "body": json.dumps({"error": "no such route"})}
        self.send_response(r["statusCode"])
        self.send_header("content-type", "application/json")
        for k, v in r.get("headers", {}).items():
            if k in ("content-encoding", "vary"):
                self.send_header(k, v)
        self._cors()
        self.end_headers()
        self.wfile.write(base64.b64decode(r["body"]) if r.get("isBase64Encoded") else r["body"].encode())

    do_GET = do_POST = do_PATCH = _go


if __name__ == "__main__":
    print("Winter Safe API on http://localhost:8000")
    ThreadingHTTPServer(("0.0.0.0", 8000), H).serve_forever()
