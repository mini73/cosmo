"""Run only in this probe's private Compose project, with a new synthetic DB."""
import base64
import hashlib
import io
import json
import threading
import time
import unittest
import unicodedata
from concurrent.futures import ThreadPoolExecutor
from tempfile import TemporaryDirectory
from urllib.parse import parse_qs, urlsplit
from uuid import uuid4

from flask import Flask
from psycopg.types.json import Jsonb

from app import db
from app.assistant_api import register_assistant
from app.answer_history import register_history
from app.map_api import register_map
from app.semantic import MODEL
from app.originals import Originals
from app.edit_api import register_edits
from app.search_api import register_search
from app.subscription import Connection
from app.subscription_service import create_service

PNG = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aL1sAAAAASUVORK5CYII=")


class SyntheticIdentity:
    plan = True

    def authorization(self):
        return "https://example.invalid/authorize"

    def exchange(self, *args):
        return dict(token="synthetic-only", duration=60, plan=self.plan)

    def revoke(self, *args):
        return True


class Contract(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        db.initialize()

    def setUp(self):
        folder = TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.originals = Originals(folder.name)
        self.identity = SyntheticIdentity()
        self.clock = 0
        self.proof = dict(included_only=True, credits_disabled=True, auto_buy_disabled=True)
        self.calls = []
        self.during_send = lambda: None

        completed = {"type": "response.completed", "response": {"status": "completed", "output": [
            {"type": "message", "role": "assistant", "content": [
                {"type": "output_text", "text": json.dumps({"status": "unanswered"})}]}]}}
        self.events = [{"type": "response.output_text.delta", "delta": "partial"}, completed]

        def send(token, body):
            self.assertEqual(token, "synthetic-only")
            self.calls.append(body)
            self.during_send()
            return io.BytesIO(b"".join(b"data: " + json.dumps(event).encode() + b"\n\n" for event in self.events))

        self.link = Connection(self.identity, lambda: self.clock, cost_controls=lambda client, session: self.proof,
                               send=send, model="synthetic-model")
        service = create_service(self.link)

        self.before_handoff = lambda: None

        self.handoffs = []

        def call(action, data):
            if action == "generate":
                self.handoffs.append(data)
                self.before_handoff()
            with service.test_client() as client:
                response = client.post("/" + action, json=data)
                return response.get_json(), response.status_code

        self.call = call
        self.app = Flask(__name__)
        register_assistant(self.app, lambda: None, db.connect, self.originals, call)
        register_history(self.app, lambda: None, db.connect, self.originals)
        register_search(self.app, lambda: None, db.connect)
        register_map(self.app, lambda: None, db.connect)
        register_edits(self.app, lambda: None, db.connect)
        self.source = str(uuid4())
        doc = uuid4()
        digest = hashlib.sha256(PNG).hexdigest()
        self.originals.publish(io.BytesIO(PNG), len(PNG), digest)
        with db.connect() as conn:
            conn.execute("UPDATE assistant_settings SET wait_reason='',paused=false,policy_revision=policy_revision+1")
            conn.execute("INSERT INTO document VALUES(%s)", (doc,))
            conn.execute("INSERT INTO original_version(id,document_id,sha,name,size) VALUES(%s,%s,%s,'fixture.png',%s)",
                         (self.source, doc, digest, len(PNG)))
            for generation in (1, 2):
                conn.execute("INSERT INTO extraction VALUES(%s,%s,%s)", (self.source, generation, Jsonb({
                    "blocks": [{"text": "EXCLUDED", "anchor": {"line": 1}},
                               {"text": "SELECTED", "anchor": {"line": 2}}]})))
        self.login()
        self.permission("question")
        self.permission("text")

    def login(self):
        state = parse_qs(urlsplit(self.link.start("owner")).query)["state"][0]
        self.link.finish("owner", {"code": "synthetic", "client_id": "registered", "state": state})

    def post(self, action, body):
        with self.app.test_client() as client:
            return client.post("/api/v1/assistant/" + action, json=body)

    def permission(self, material, allowed=True):
        response = self.post("permission", dict(version=self.source, generation=1, purpose="ask",
                                                material=material, allowed=allowed, background=False))
        self.assertEqual(response.status_code, 200)

    def ask(self, entry=None, action="ask", **overrides):
        body=dict({"sources": [dict({"version":self.source,"generation":1}, **(entry or {}))],
                   "question":"synthetic?"}, **overrides)
        preview=self.post("preview",dict(body,purpose=action))
        if preview.status_code==200 and "review" in preview.json:
            body.update(review=preview.json["review"],max_calls=preview.json["max_calls"])
        return self.post(action,body)

    def test_cost_session_and_spoofed_flags(self):
        for field in tuple(self.proof):
            for value in (False, None, 1):
                self.proof[field] = value
                self.assertEqual(self.ask(included_only=True, credits_disabled=True).status_code, 403)
            self.proof[field] = True
        self.link.disconnect()
        self.identity.plan = False
        self.login()
        self.assertEqual(self.ask().status_code, 403)
        self.link.disconnect()
        self.identity.plan = True
        self.login()
        self.clock = 61
        self.assertEqual(self.ask().status_code, 403)
        self.assertEqual(self.calls, [])

    def test_local_rule_after_extraction_is_visible_and_respects_exclusion(self):
        with db.connect() as conn:
            conn.execute("INSERT INTO extract_job(id,version,status,generation) VALUES(%s,%s,'ready',1)",
                         (uuid4(), self.source))
        endpoint="/api/v1/files/"+self.source
        with self.app.test_client() as client:
            rule=dict(scope="document", label="지역 분류", reason="소유자 규칙", excluded=False)
            self.assertEqual(client.post(endpoint+"/rules", json=rule).status_code,200)
            self.assertEqual(client.get(endpoint+"/edits").json["suggestions"], [["지역 분류","rule","소유자 규칙"]])
            self.assertEqual(client.post(endpoint+"/edits", json=dict(revision=0,fields={"excluded":["지역 분류"]})).status_code,200)
            self.assertEqual(client.get(endpoint+"/edits").json["suggestions"], [])
            self.assertEqual(client.post(endpoint+"/edits", json=dict(revision=1,undo=True)).status_code,200)
            self.assertEqual(client.get(endpoint+"/edits").json["suggestions"][0][0], "지역 분류")
        self.assertFalse(self.calls)

    def test_changed_selection_or_generation_cannot_use_review(self):
        entry = dict(version=self.source, generation=1, blocks=[2])
        body = dict(question="bounded", sources=[entry])
        review = self.post("preview", dict(body, purpose="ask")).json
        body.update(review=review["review"], max_calls=review["max_calls"])
        self.assertEqual(self.post("ask", dict(body, max_calls=True)).status_code, 422)
        self.assertEqual(self.post("ask", dict(body, sources=[dict(entry, blocks=[1])])).status_code, 428)
        with db.connect() as conn:
            conn.execute("INSERT INTO extract_job(id,version,status,generation) VALUES(%s,%s,'queued',2)",
                         (uuid4(), self.source))
        self.assertEqual(self.post("ask", body).status_code, 409)
        self.assertFalse(self.calls)

    def test_versions_blocks_images_and_purpose(self):
        for entry in ({"generation": 2}, {"version": str(uuid4())}, {"image": True}):
            self.assertEqual(self.ask(entry).status_code, 403)
        self.assertEqual(self.ask(action="summary").status_code, 403)
        self.assertEqual(self.ask(background=True).status_code, 403)
        self.assertEqual(self.ask({"blocks": [3]}).status_code, 400)
        self.assertEqual(self.calls, [])
        self.assertEqual(self.ask({"blocks": [2]}).status_code, 201)
        self.assertIn("SELECTED", str(self.calls[0]))
        self.assertNotIn("EXCLUDED", str(self.calls[0]))
        self.assertNotIn("input_image", str(self.calls[0]))
        self.permission("image")
        self.assertEqual(self.ask({"blocks": [2], "image": True}).status_code, 400)
        response = self.ask({"image": True})
        self.assertEqual(response.status_code, 201)
        self.assertIn("data:image/png;base64," + base64.b64encode(PNG).decode(), str(self.calls[1]))
        self.assertIs(self.calls[1]["store"], False)
        self.assertIs(self.calls[1]["stream"], True)
        self.permission("image", False)
        self.assertEqual(self.ask({"image": True}).status_code, 403)
        with self.app.test_client() as client:
            history = client.get("/api/v1/assistant/history").json["records"]
        self.assertIsNone(next(r for r in history if r["id"] == response.json["id"])["answer"])
        self.assertEqual(len(self.calls), 2)

    def test_revoke_during_response(self):
        self.during_send = lambda: self.permission("text", False)
        self.assertEqual(self.ask().status_code, 409)
        self.assertEqual(self.ask().status_code, 403)
        self.assertEqual(len(self.calls), 1)
        with db.connect() as conn:
            self.assertFalse(conn.execute("SELECT 1 FROM ai_record WHERE sources @> %s",
                                          (Jsonb([{"version": self.source}]),)).fetchone())

    def test_concurrent_duplicate_and_replay(self):
        entered, release = threading.Event(), threading.Event()
        def wait():
            entered.set()
            self.assertTrue(release.wait(5))
        self.during_send = wait
        with ThreadPoolExecutor(max_workers=1) as executor:
            first = executor.submit(self.ask)
            try:
                self.assertTrue(entered.wait(5))
                self.assertEqual(self.ask().status_code, 409)
            finally:
                release.set()
            self.assertEqual(first.result().status_code, 201)
        self.assertTrue(self.ask().json["cached"])
        self.assertEqual(len(self.calls), 1)

    def test_cost_revoked_at_final_handoff(self):
        self.before_handoff = lambda: self.proof.update(credits_disabled=None)
        self.assertEqual(self.ask().status_code, 403)
        self.assertEqual(self.calls, [])
        with db.connect() as conn:
            row = conn.execute("SELECT status,dispatches FROM ai_run ORDER BY created DESC LIMIT 1").fetchone()
        self.assertEqual(row, ("rejected", 0))

    def test_document_revoked_before_broker_acceptance(self):
        self.before_handoff = lambda: self.permission("text", False)
        self.assertEqual(self.ask().status_code, 403)
        self.assertEqual(self.calls, [])

    def test_changed_login_at_final_handoff(self):
        def replace_login():
            self.link.disconnect()
            self.login()
        self.before_handoff = replace_login
        self.assertEqual(self.ask().status_code, 403)
        self.assertEqual(self.calls, [])

    def test_incomplete_stream_is_not_saved_or_replayed(self):
        self.events.pop()
        self.assertEqual(self.ask().status_code, 422)
        self.assertEqual(self.ask().status_code, 409)
        self.assertEqual(len(self.calls), 1)

    def test_quota_event_stops_further_requests(self):
        self.events = [{"type": "error", "code": "subscription_sharing_usage_limit_exceeded"}]
        self.assertEqual(self.ask().status_code, 429)
        self.assertEqual(self.ask(question="another question").status_code, 409)
        self.assertEqual(len(self.calls), 1)

    def test_running_request_finishes_then_waiting_requests_follow_priority(self):
        for purpose in ("summary", "classify"):
            for material in ("text", "question"):
                response = self.post("permission", dict(version=self.source, generation=1, purpose=purpose,
                                                        material=material, allowed=True, background=False))
                self.assertEqual(response.status_code, 200)
        entered, release = threading.Event(), threading.Event()
        order = []
        def observe():
            task = json.loads(self.calls[-1]["input"][0]["content"][0]["text"])["task"]
            order.append(task)
            if len(order) == 1:
                entered.set()
                self.assertTrue(release.wait(10))
        self.during_send = observe
        with ThreadPoolExecutor(max_workers=3) as workers:
            active = workers.submit(self.ask, action="classify")
            try:
                self.assertTrue(entered.wait(5))
                summary = workers.submit(self.ask, action="summary")
                question = workers.submit(self.ask)
                deadline = time.monotonic() + 5
                while time.monotonic() < deadline:
                    with db.connect() as conn:
                        waiting = conn.execute("SELECT count(*) FROM ai_run WHERE status='queued'").fetchone()[0]
                    if waiting == 2 or len(order) > 1:
                        break
                    time.sleep(0.02)
                self.assertEqual(waiting, 2)
                self.assertEqual(order, ["classify"])
            finally:
                release.set()
            for job in (active, question, summary):
                self.assertEqual(job.result().status_code, 201)
        self.assertEqual(order, ["classify", "ask", "summary"])

    def test_usage_check_unavailable_requires_manual_resume(self):
        self.events = [{"type": "response.failed", "response": {"error": {
            "code": "subscription_sharing_usage_unavailable"}}}]
        self.assertEqual(self.ask().status_code, 503)
        self.assertEqual(self.ask(question="different").status_code, 409)
        self.assertTrue(self.link.status()["connected"])
        self.assertEqual(len(self.calls), 1)
        self.assertEqual(self.post("resume", {}).status_code, 200)
        self.events = [{"type": "response.completed", "response": {"status": "completed", "output": [
            {"type": "message", "role": "assistant", "content": [
                {"type": "output_text", "text": '{"status":"unanswered"}'}]}]}}]
        self.assertEqual(self.ask(question="retry after resume").status_code, 201)
        self.assertEqual(len(self.calls), 2)

    def test_search_matches_mac_filename_and_opens_matching_body(self):
        term = "관측원고"
        original_name = unicodedata.normalize("NFD", term + " 수정표.txt")
        document, version = uuid4(), uuid4()
        with db.connect() as conn:
            conn.execute("INSERT INTO document VALUES(%s)", (document,))
            conn.execute("""INSERT INTO original_version(id,document_id,sha,name,size)
                VALUES(%s,%s,%s,%s,%s)""", (version, document, hashlib.sha256(PNG).hexdigest(), original_name, len(PNG)))
            conn.execute("INSERT INTO extract_job(id,version,status,generation) VALUES(%s,%s,'ready',1)", (uuid4(), version))
            conn.execute("INSERT INTO extraction VALUES(%s,1,%s)", (version, Jsonb({
                "status":"ready", "blocks":[{"text":term + " 본문", "anchor":{"line":1}}]})))
        with self.app.test_client() as client:
            for q, kind, block in [(term,"body",1), (unicodedata.normalize("NFD",term),"body",1), ("수정표","name",0)]:
                with self.subTest(q=q):
                    response = client.get("/api/v1/search", query_string={"q":q,"scope":str(version)})
                    self.assertEqual(response.status_code, 200)
                    rows = response.get_json()["results"]
                    self.assertEqual([(r["source"],r["kind"],r["block"],r["title"]) for r in rows],
                                     [(str(version),kind,block,original_name)])

    def test_explicit_reference_resolves_a_unique_equivalent_filename(self):
        name = "회의록-" + str(uuid4()) + ".txt"
        target_doc, target, citing_doc, citing = (uuid4() for _ in range(4))
        with db.connect() as conn:
            for doc, ver, title in [(target_doc,target,unicodedata.normalize("NFD",name)), (citing_doc,citing,"links.txt")]:
                conn.execute("INSERT INTO document VALUES(%s)", (doc,))
                conn.execute("INSERT INTO original_version(id,document_id,sha,name,size) VALUES(%s,%s,%s,%s,%s)",
                             (ver,doc,hashlib.sha256(PNG).hexdigest(),title,len(PNG)))
            extraction = {"status":"ready","blocks":[{"text":"[[" + name + "]]","anchor":{"line":1}}]}
            conn.execute("INSERT INTO extraction VALUES(%s,1,%s)", (citing,Jsonb(extraction)))
            self.assertEqual(conn.execute("SELECT target_version,block FROM map_edge WHERE source_version=%s AND kind='reference'",
                                          (citing,)).fetchall(), [(target,1)])
            # A new citation cannot select between distinct documents with equivalent names.
            duplicate_doc, second_citing = uuid4(), uuid4()
            conn.execute("INSERT INTO document VALUES(%s)", (duplicate_doc,))
            conn.execute("INSERT INTO original_version(id,document_id,sha,name,size) VALUES(%s,%s,%s,%s,%s)",
                         (uuid4(),duplicate_doc,hashlib.sha256(PNG).hexdigest(),name,len(PNG)))
            conn.execute("INSERT INTO original_version(id,document_id,sha,name,size) VALUES(%s,%s,%s,%s,%s)",
                         (second_citing,citing_doc,hashlib.sha256(PNG).hexdigest(),"links-v2.txt",len(PNG)))
            conn.execute("INSERT INTO extraction VALUES(%s,1,%s)", (second_citing,Jsonb(extraction)))
            self.assertEqual(conn.execute("SELECT count(*) FROM map_edge WHERE source_version=%s AND kind='reference'",
                                          (second_citing,)).fetchone(), (0,))

    def test_similar_documents_with_shared_intro_rank_by_body(self):
        source, same_intro, same_subject = [uuid4() for _ in range(3)]
        intro, subject, other = [json.dumps([int(i == axis) for i in range(384)]) for axis in range(3)]
        near_intro = json.dumps([0.8, 0.6] + [0] * 382)
        with db.connect() as conn:
            for doc, vectors in [(source, [intro, subject, subject]),
                                 (same_intro, [intro, other, other]),
                                 (same_subject, [near_intro, subject, subject])]:
                version = uuid4()
                conn.execute("INSERT INTO document VALUES(%s)", (doc,))
                conn.execute("INSERT INTO original_version(id,document_id,sha,name,size) VALUES(%s,%s,%s,'topic.txt',1)",
                             (version, doc, "1"*64))
                blocks = [{"text": f"paragraph {i}", "anchor": {"line": i}} for i in range(1, 4)]
                conn.execute("INSERT INTO extraction VALUES(%s,1,%s)", (version, Jsonb({"status":"ready","blocks":blocks})))
                for i, vector in enumerate(vectors, 1):
                    conn.execute("""INSERT INTO passage_vector SELECT epoch,%s,%s::vector FROM search_passage
                                    WHERE source=%s AND kind='body' AND block=%s""", (MODEL, vector, version, i))
        def neighbors():
            edges = self.app.test_client().get(f"/api/v1/map/relations/{source}").get_json()["edges"]
            return list(dict.fromkeys(e["target"] if e["source"] == str(source) else e["source"]
                                      for e in edges if e["kind"] == "similar"))
        expected = [str(same_subject), str(same_intro)]
        self.assertEqual(neighbors(), expected)
        self.app.test_client().get("/api/v1/map/relations")
        self.assertEqual(neighbors(), expected)

    def test_classification_outage_preserves_search_and_user_labels(self):
        edits = f"/api/v1/files/{self.source}/edits"
        passage = "여름 관측 기록"
        with db.connect() as conn:
            conn.execute("INSERT INTO extract_job(id,version,status,generation) VALUES(%s,%s,'ready',3)",
                         (uuid4(), self.source))
            conn.execute("INSERT INTO extraction VALUES(%s,3,%s)", (self.source, Jsonb({
                "status": "ready", "blocks": [{"text": passage, "anchor": {"page": 7}}]})))
        with self.app.test_client() as client:
            result = client.post(edits, json={"revision": 0, "fields": {"classification": ["고정"]}})
            self.assertEqual(result.status_code, 200)
        for material in ("text", "question"):
            self.assertEqual(self.post("permission", dict(version=self.source, generation=3, purpose="classify",
                material=material, allowed=True, background=False)).status_code, 200)

        def assert_search(tag):
            with self.app.test_client() as client:
                response = client.get("/api/v1/search", query_string=dict(q=passage, scope=self.source, tag=tag))
                self.assertEqual(response.status_code, 200)
                hit, = response.json["results"]
                self.assertEqual((hit["source"], hit["generation"], hit["block"], hit["anchor"], hit["snippet"]),
                                 (self.source, 3, 1, {"page": 7}, passage))
                self.assertEqual(client.get(edits).json["fields"]["classification"], ["고정"])

        citation = dict(version=self.source, generation=3, block=1, quote=passage)
        def classification(labels):
            answer = dict(status="supported", text=passage, citations=[citation], labels=labels)
            return [{"type": "response.completed", "response": {"status": "completed", "output": [
                {"type": "message", "role": "assistant", "content": [
                    {"type": "output_text", "text": json.dumps(answer, ensure_ascii=False)}]}]}}]

        def classify(question):
            return self.ask({"generation": 3}, action="classify", question=question)

        self.events = classification(["기존 제안", "고정"])
        self.assertEqual(classify("첫 분류").status_code, 201)
        assert_search("기존 제안")
        self.events = [{"type": "response.failed", "response": {"error": {
            "code": "subscription_sharing_usage_limit_exceeded"}}}]
        self.assertEqual(classify("다시 분류").status_code, 429)
        self.assertEqual(classify("다시 분류").status_code, 409)
        assert_search("기존 제안")
        assert_search("고정")
        self.assertEqual(len(self.calls), 2)
        self.assertEqual(self.post("resume", {}).status_code, 200)
        assert_search("고정")
        self.events = classification(["새 제안", "고정"])
        self.assertEqual(classify("다시 분류").status_code, 201)
        assert_search("고정")
        assert_search("새 제안")
        with self.app.test_client() as client:
            self.assertEqual(client.get(edits).json["suggestions"], [["새 제안", "ai", passage]])
        self.assertEqual(len(self.calls), 3)

    def test_classification_vocabulary_reaches_model_and_invalidates_only_classification_cache(self):
        fields = {"classification": ["사용자 고정"], "tags": ["별빛"], "excluded": ["제외 분류"]}
        with db.connect() as conn:
            conn.execute("INSERT INTO tag_alias VALUES ('분광학','분광 관측')")
            conn.execute("INSERT INTO annotations VALUES(%s,1,%s)", (self.source, Jsonb(fields)))
            other = uuid4()
            doc = uuid4()
            conn.execute("INSERT INTO document VALUES (%s)", (doc,))
            conn.execute("INSERT INTO original_version(id,document_id,sha,name,size) VALUES(%s,%s,'fixture','other',0)", (other,doc))
            conn.execute("INSERT INTO annotations VALUES(%s,1,%s)", (other,Jsonb({"classification":["미동의 문서의 분류"]})))
        for material in ("text", "question"):
            self.assertEqual(self.post("permission", dict(version=self.source, generation=1, purpose="classify",
                material=material, allowed=True, background=False)).status_code, 200)

        def classify():
            return self.ask(action="classify", question="자료 주제를 분류해 주세요.")

        self.assertEqual(classify().status_code, 201)
        def model_input():
            return json.loads(self.calls[-1]["input"][0]["content"][0]["text"])
        candidates = model_input()["classification_candidates"]
        self.assertEqual(candidates["분광 관측"], ["분광학"])
        self.assertIn("별빛", candidates)
        self.assertNotIn("제외 분류", candidates)
        self.assertNotIn("미동의 문서의 분류", candidates)
        self.assertIn("사용자 고정", candidates)
        self.assertTrue(classify().json["cached"])
        with db.connect() as conn:
            conn.execute("INSERT INTO tag_alias VALUES ('광학실험','광학 실험')")
        cite = dict(version=self.source, generation=1, block=2, quote="SELECTED")
        reply = dict(status="supported", text="SELECTED", citations=[cite],
                     labels=["분광학","분광 관측","사용자 고정","제외 분류","별개의 연구"])
        self.events = [{"type": "response.completed", "response": {"status":"completed", "output":[
            {"type":"message","role":"assistant","content":[{"type":"output_text","text":json.dumps(reply)}]}]}}]
        self.assertEqual(classify().status_code, 201)
        self.assertEqual(model_input()["classification_candidates"]["광학 실험"], ["광학실험"])
        with db.connect() as conn:
            self.assertEqual(set(r[0] for r in conn.execute("SELECT label FROM suggested_label WHERE version=%s",
                (self.source,))), {"분광 관측", "별개의 연구"})
            self.assertEqual(conn.execute("SELECT fields FROM annotations WHERE version=%s",(self.source,)).fetchone()[0], fields)
        self.assertEqual(self.ask().status_code, 201)
        self.assertNotIn("classification_candidates", model_input())

    def test_duplicate_broker_delivery(self):
        self.assertEqual(self.ask().status_code, 201)
        _, status = self.call("generate", self.handoffs[0])
        self.assertEqual(status, 409)
        self.assertEqual(len(self.calls), 1)

    def test_timeout_no_retransmission(self):
        def timeout():
            raise TimeoutError()
        self.during_send = timeout
        self.assertEqual(self.ask().status_code, 503)
        self.assertEqual(self.ask().status_code, 409)
        self.assertEqual(len(self.calls), 1)


if __name__ == "__main__":
    unittest.main(verbosity=2)
