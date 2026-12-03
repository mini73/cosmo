import tempfile
import unittest
from pathlib import Path
from email.message import EmailMessage
from parser.extract import extract
from app.planner_rules import suggestion


class FollowupTest(unittest.TestCase):
    def parse(self, ext, raw):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp, "sample." + ext)
            path.write_bytes(raw)
            return extract(path)

    def test_mail_attachment_not_body(self):
        m = EmailMessage()
        m["Subject"] = "합성 제목"
        m.set_content("합성 본문")
        m.add_attachment(b"hidden", maintype="application", subtype="octet-stream", filename="file.bin")
        r = self.parse("eml", m.as_bytes())
        self.assertTrue(any("합성 본문" in b["text"] for b in r["blocks"]))
        self.assertTrue(any(b["anchor"].get("attachment") == "file.bin" for b in r["blocks"]))
        self.assertNotIn("hidden", str(r["blocks"]))

    def test_subtitle_position(self):
        r = self.parse("vtt", b"WEBVTT\n\n00:00:01.000 --> 00:00:03.500\ncaption\n")
        self.assertEqual(r["blocks"][0]["anchor"]["start_ms"], 1000)
        self.assertEqual(r["blocks"][0]["text"], "caption")

    def test_archive_rejects_invalid_batch_before_emitting(self):
        from io import BytesIO
        from zipfile import ZipFile
        f = BytesIO()
        with ZipFile(f,"w") as z:
            z.writestr("valid.txt","fixture")
            z.writestr("../outside.txt","fixture")
        parsed = self.parse("zip",f.getvalue())
        self.assertEqual(parsed["status"],"failed")
        self.assertEqual(parsed["blocks"],[])

    def test_grounded_domain(self):
        for text, domain in [("강의 핵심: 광합성은 빛을 이용한다", "공부"), ("회의 후속: 초안 검토", "업무"), ("여가 목표: 강변 산책", "개인")]:
            proposal = suggestion([{"text":text, "anchor":{"line":2}}])
            self.assertEqual(proposal["domain"], domain)
            self.assertEqual(proposal["evidence"][0]["quote"], text)
            self.assertIsNone(proposal["source_date"])

    def test_meeting_reference_is_scoped_and_reversible(self):
        from app.planner_rules import meeting_references
        sources=[dict(version="a",title="요약.txt",allowed=True),dict(version="b",title="비공개.txt",allowed=False)]
        quote="회의 후속: 초안 검토, 담당: 작성팀, 기한: 2026-12-01, 관련 문서: 요약.txt"
        facts=suggestion([{"text":quote}])
        self.assertEqual(facts["source_date"],"2026-12-01")
        self.assertIn("작성팀",facts["reason"])
        self.assertEqual(meeting_references(facts,"src",sources),[{"version":"a","title":"요약.txt"}])
        sources[0]["allowed"]=False
        self.assertEqual(meeting_references(facts,"src",sources),[])

    def test_mobile_share_source_and_original_text(self):
        import json
        share=dict(format="gyeol-share-1",title="합성",url="https://example.invalid/page",text="첫째\n둘째")
        parsed=self.parse("gyeolshare", json.dumps(share).encode())
        self.assertEqual([b["text"] for b in parsed["blocks"]],[share["title"],share["url"],share["text"]])
        share["url"]="file:///private"
        self.assertEqual(self.parse("gyeolshare",json.dumps(share).encode())["status"],"failed")
