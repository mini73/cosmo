import unittest
from app.retrieval import search_terms, validate_citations

class SearchContracts(unittest.TestCase):
    def test_question_keeps_document_code(self):
        self.assertIn("gy-001",search_terms("GY-001의 지정 장소는 어디입니까?"))

    def test_decomposed_hangul_excerpt_keeps_the_matched_context(self):
        import unicodedata
        from app.retrieval import snippet

        body = "앞 " * 160 + unicodedata.normalize("NFD", "분광 관측")
        self.assertIn("분광 관측", snippet(body, search_terms("분광")))

    def test_citation_is_bound_to_version_generation_and_block(self):
        source={"version":"A","generation":2,"block":1,"text":"마감일은 미기재"}
        citation=dict(version="A",generation=2,block=1,quote="미기재")
        self.assertTrue(validate_citations([source],[citation]))
        self.assertFalse(validate_citations([source],[dict(citation,version="B")]))
        self.assertFalse(validate_citations([source],[dict(citation,quote="11월 25일")]))

    def test_number_from_other_document_cannot_be_attached_to_quote(self):
        from app.retrieval import supported_part
        source={"version":"U003","generation":1,"block":1,"text":"마감일은 미기재"}
        cite=dict(version="U003",generation=1,block=1,quote="미기재")
        self.assertFalse(supported_part([source],dict(status="supported",text="마감은 12월 4일",citations=[cite])))

    def test_table_locators_do_not_become_numeric_evidence(self):
        from app.retrieval import supported_part
        src=[dict(version="v",generation=1,block=n,text=t,cell=dict(table=1,row=3,column=n-4))
             for n,t in ((5,"날짜"),(6,"10월 19일"))]
        cites=[dict(version="v",generation=1,block=b["block"],quote=b["text"]) for b in src]
        def valid(text):
            return supported_part(src,dict(text=text,status="partial",citations=cites))
        self.assertTrue(valid("표 1의 3행 2열은 10월 19일입니다(블록 5–6)."))
        self.assertFalse(valid("3행 비용은 6원입니다."))
        self.assertFalse(valid("표 1의 19행은 10월 19일입니다."))
        self.assertFalse(valid("블록 4–6의 날짜입니다."))
