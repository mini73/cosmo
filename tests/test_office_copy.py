import io
import unittest
from zipfile import ZipFile
from app.office_copy import replace_office_text

class OfficeCopyTest(unittest.TestCase):
    def test_exact_run_and_other_members(self):
        raw = io.BytesIO()
        with ZipFile(raw,"w") as z:
            z.writestr("word/document.xml",'<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:r><w:t>old</w:t></w:r></w:p></w:document>')
            z.writestr("word/styles.xml",b"untouched")
        changed = replace_office_text(raw.getvalue(),"docx","old","new & text")
        with ZipFile(io.BytesIO(changed)) as z:
            self.assertIn(b"new &amp; text",z.read("word/document.xml"))
            self.assertEqual(z.read("word/styles.xml"),b"untouched")
        with self.assertRaises(ValueError):
            replace_office_text(raw.getvalue(),"docx","missing","anything")

    def test_presentation_and_workbook_copy(self):
        from app.office_copy import replace_office_text
        def package(members):
            buf=io.BytesIO()
            with ZipFile(buf,"w") as z:
                for path,xml in members.items():z.writestr(path,xml)
            return buf.getvalue()
        slide="ppt/slides/slide1.xml"
        raw=package({slide:'<a:r xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:t>old</a:t></a:r>'})
        with ZipFile(io.BytesIO(replace_office_text(raw,"pptx","old","new"))) as z:
            self.assertIn(b">new<",z.read(slide))
        ns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"
        strings="xl/sharedStrings.xml"
        sheet="xl/worksheets/sheet1.xml"
        cell='<c r="A1" t="s"><v>0</v></c>'
        members={strings:f'<sst xmlns="{ns}"><si><t>old</t></si></sst>',sheet:f'<worksheet xmlns="{ns}">{cell}</worksheet>'}
        with ZipFile(io.BytesIO(replace_office_text(package(members),"xlsx","old","new"))) as z:
            self.assertEqual(z.read(sheet),members[sheet].encode())
            self.assertIn(b">new<",z.read(strings))
        members[sheet]=members[sheet].replace("</worksheet>",cell.replace("A1","B1")+"</worksheet>")
        with self.assertRaises(ValueError):replace_office_text(package(members),"xlsx","old","new")
