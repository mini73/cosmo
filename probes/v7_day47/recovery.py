"""Run with the isolated v7_day43_44 Compose fixture, mounted at /day47."""
import json
import sys
import threading
import unittest
from http.server import BaseHTTPRequestHandler, HTTPServer
from urllib.parse import parse_qs, urlsplit
from urllib.request import Request, urlopen
from uuid import uuid4

sys.path.insert(0, "/trial")
import verify as fixture
from flask import Flask
from app import db
from app.subscription_api import register_subscription
from psycopg.types.json import Jsonb


class Response(BaseHTTPRequestHandler):
    def do_POST(self):
        self.rfile.read(int(self.headers["Content-Length"]))
        self.send_response(self.server.status)
        self.end_headers()
        self.wfile.write(self.server.event)

    def log_message(self, *args):
        pass


class Recovery(fixture.Contract):
    def setUp(self):
        super().setUp()
        accounts = Flask("synthetic-subscription")
        register_subscription(accounts, lambda: "fixture-owner", self.call)
        self.accounts = accounts.test_client()
        self.client = self.app.test_client()
        self.edits = f"/api/v1/files/{self.source}/edits"
        self.passage = "합성 별자리 관측 기록"
        self.fields = {"classification": ["고정 분류"], "excluded": ["제외 분류"]}
        with db.connect() as conn:
            conn.execute("INSERT INTO extract_job(id,version,status,generation) VALUES(%s,%s,'ready',3)",
                         (uuid4(), self.source))
            conn.execute("INSERT INTO extraction VALUES(%s,3,%s)", (self.source, Jsonb({
                "status": "ready", "blocks": [{"text": self.passage, "anchor": {"page": 7}}]})))
        self.assertEqual(self.client.post(self.edits, json={"revision": 0, "fields": self.fields}).status_code, 200)
        for material in ("text", "question"):
            self.assertEqual(self.post("permission", dict(version=self.source, generation=3, purpose="classify",
                material=material, allowed=True, background=False)).status_code, 200)
        self.server = None
        self.addCleanup(self.stop_provider)
        self.start_provider(0)
        self.port = self.server.server_port
        self.attempts = 0

        def send(token, body):
            self.assertEqual(token, "synthetic-only")
            self.attempts += 1
            return urlopen(Request(f"http://127.0.0.1:{self.port}/", data=json.dumps(body).encode()), timeout=2)

        self.link.send = send
        self.assertEqual(self.classify("초기 분류").status_code, 201)
        self.original = self.snapshot()
        self.assertEqual(self.attempts, 1)

    def start_provider(self, port):
        self.server = HTTPServer(("127.0.0.1", port), Response)
        self.server.status = 200
        answer = dict(status="supported", text=self.passage, labels=["기존 제안", "고정 분류", "제외 분류"],
                      citations=[dict(version=self.source, generation=3, block=1, quote=self.passage)])
        event = {"type": "response.completed", "response": {"status": "completed", "output": [
            {"type": "message", "role": "assistant", "content": [{"type": "output_text", "text": json.dumps(answer)}]}]}}
        self.server.event = b"data: " + json.dumps(event).encode() + b"\n\n"
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()

    def stop_provider(self):
        if self.server:
            self.server.shutdown()
            self.server.server_close()
            self.thread.join()
            self.server = None

    def classify(self, question="재분류"):
        return self.ask({"generation": 3}, action="classify", question=question)

    def snapshot(self):
        edits = self.client.get(self.edits).get_json()
        for name, value in self.fields.items():
            self.assertEqual(edits["fields"][name], value)
        self.assertEqual(edits["suggestions"], [["기존 제안", "ai", self.passage]])
        hits = []
        for tag in ("", "고정 분류", "기존 제안", "제외 분류"):
            response = self.client.get("/api/v1/search", query_string=dict(q=self.passage, scope=self.source, tag=tag))
            self.assertEqual(response.status_code, 200)
            results = response.json["results"]
            if tag == "제외 분류":
                self.assertEqual(results, [])
                continue
            hit, = results
            record = tuple(hit[k] for k in ("source", "generation", "block", "anchor", "snippet"))
            self.assertEqual(record, (self.source, 3, 1, {"page": 7}, self.passage))
            hits.append(record)
        return edits, hits

    def state(self):
        return self.client.get("/api/v1/assistant/state").json

    def relogin(self):
        def account(action, args):
            result = self.accounts.post("/api/v1/subscription/" + action, json=args)
            self.assertEqual(result.status_code, 200, result.json)
            return result.json
        state = parse_qs(urlsplit(account("start", {})["url"]).query)["state"][0]
        self.assertTrue(account("finish", {"state": state, "code": "fixture", "client_id": "registered"})["plan_granted"])

    def check_manual(self, question="재분류"):
        attempts = self.attempts
        self.assertEqual(self.snapshot(), self.original)
        self.assertEqual(self.post("resume", {}).status_code, 200)
        self.assertEqual(self.snapshot(), self.original)
        self.assertEqual(self.attempts, attempts)
        self.assertEqual(self.classify(question).status_code, 201)
        self.assertEqual(self.attempts, attempts + 1)
        self.assertEqual(self.snapshot(), self.original)

    def test_network_recovery(self):
        self.stop_provider()
        self.assertEqual(self.classify().status_code, 503)
        self.assertEqual(self.state()["wait"], "연결 중단")
        self.assertEqual(self.snapshot(), self.original)
        self.assertEqual(self.classify().status_code, 409)
        self.start_provider(self.port)
        self.assertEqual(self.classify().status_code, 409)
        self.assertEqual(self.attempts, 2)
        self.check_manual()

    def test_local_expiry(self):
        self.clock = 61
        self.assertEqual(self.classify().status_code, 403)
        self.assertTrue(self.link.status()["requires_signin"])
        self.assertEqual(self.snapshot(), self.original)
        self.relogin()
        self.assertEqual(self.attempts, 1)
        self.assertEqual(self.snapshot(), self.original)
        self.assertEqual(self.classify().status_code, 409)
        self.assertEqual(self.state()["message"], "수동 재개 필요")
        self.assertEqual(self.attempts, 1)
        self.check_manual()

    def test_relogin_without_failed_dispatch(self):
        self.clock = 61
        self.relogin()
        self.assertEqual(self.classify().status_code, 409)
        self.assertEqual(self.attempts, 1)
        self.check_manual()

    def test_provider_401(self):
        self.server.status = 401
        failure = self.classify()
        self.assertEqual(failure.status_code, 503)
        self.assertIn("재인증 필요", failure.json["error"])
        self.assertEqual(self.state()["message"], "재인증 필요")
        self.assertFalse(self.state()["connected"])
        self.assertEqual(self.snapshot(), self.original)
        self.server.status = 200
        self.assertEqual(self.post("resume", {}).status_code, 409)
        self.assertEqual(self.classify().status_code, 409)
        self.relogin()
        self.assertEqual(self.classify().status_code, 409)
        self.assertEqual(self.state()["message"], "수동 재개 필요")
        self.assertEqual(self.attempts, 2)
        self.check_manual()


if __name__ == "__main__":
    names = ("test_network_recovery", "test_local_expiry", "test_provider_401", "test_relogin_without_failed_dispatch")
    suite = unittest.TestSuite(Recovery(name) for name in names)
    sys.exit(not unittest.TextTestRunner(verbosity=2).run(suite).wasSuccessful())
