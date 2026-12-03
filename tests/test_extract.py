from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from parser.extract import extract


class ExtractTests(unittest.TestCase):
    def test_long_korean_markdown_has_stable_line_anchors(self):
        with TemporaryDirectory() as d:
            src=Path(d)/"text.md"
            src.write_text("\r\n\r\n".join("문단 "+str(i) for i in range(51)),encoding="cp949")
            data=extract(src)
            self.assertEqual(data["blocks"][-1]["text"],"문단 50")
            self.assertEqual(data["blocks"][-1]["anchor"]["line"],101)

    def test_invalid_pdf_never_looks_complete(self):
        with TemporaryDirectory() as d:
            src=Path(d)/"bad.pdf"
            src.write_bytes(b"plain text")
            self.assertEqual(extract(src)["status"],"failed")

    def test_numeric_display_preserves_unit_and_empty(self):
        from parser.display import displayed
        self.assertEqual(displayed("1234.50",'#,##0.00 "kg"'),("1,234.50 kg",True))
        self.assertEqual(displayed(None,"0.00"),(None,True))
        self.assertEqual(displayed("0.25","0%"),("25%",True))

    def test_pptx_uses_presentation_order_and_note_relationship(self):
        from zipfile import ZipFile
        with TemporaryDirectory() as d:
            src=Path(d)/"reordered.pptx"
            with ZipFile(src,"w") as z:
                z.writestr("ppt/presentation.xml",'<p xmlns:r="rel"><sldIdLst><sldId r:id="later"/><sldId r:id="first"/></sldIdLst></p>')
                z.writestr("ppt/_rels/presentation.xml.rels",'<r><Relationship Id="later" Target="slides/slide2.xml"/><Relationship Id="first" Target="slides/slide1.xml"/></r>')
                for n in (1,2): z.writestr(f"ppt/slides/slide{n}.xml",f"<s><spTree><sp><t>S{n}</t></sp></spTree></s>")
                z.writestr("ppt/slides/_rels/slide2.xml.rels",'<r><Relationship Id="N" Type="test/notesSlide" Target="../notesSlides/notesSlide9.xml"/></r>')
                z.writestr("ppt/notesSlides/notesSlide9.xml","<note><t>발표자 메모</t></note>")
            blocks=extract(src)["blocks"]
            self.assertEqual([b["text"] for b in blocks],["S2","발표자 메모","S1"])
            self.assertEqual([b["anchor"]["slide"] for b in blocks],[1,1,2])

    def test_declared_mime_cannot_override_content_checks(self):
        with TemporaryDirectory() as d:
            src=Path(d)/"sample.txt"
            src.write_text("첫 줄\n둘째 줄\n\n다음 문단",encoding="utf8")
            wrong=extract(src,declared_mime="application/pdf")
            self.assertEqual(wrong["status"],"failed")
            good=extract(src,declared_mime="text/plain")
            self.assertEqual([b["anchor"]["paragraph"] for b in good["blocks"]],[1,1,2])
