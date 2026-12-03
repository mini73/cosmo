import unittest
from app.schedule_context import contextual_schedules

def b(text, **anchor):
    return {"text":text, "anchor":anchor}

class ContextTests(unittest.TestCase):
    def test_separate_schedule_sentences_in_one_block(self):
        text = "연습 시험은 10월 19일 14:00부터 15:30까지 진행한다. 신청 마감은 10월 12일이다."
        facts = list(contextual_schedules([b(text, paragraph=1)]))
        self.assertEqual(
            [(f["schedule_type"], f["dates"][0]["day"], f["start"], f["end"], f["source_date"]) for f in facts],
            [("시험일", 19, "14:00", "15:30", None), ("신청 마감", 12, None, None, None)],
        )
        for fact in facts:
            ref, = fact["evidence"]
            self.assertEqual(ref["block"], 1)
            self.assertIn(ref["quote"], text)
        for unclear in (
            "시험은 8월 2일이 아니다. 신청 마감은 별도 공지한다.",
            "예시: 시험은 8월 2일이다. 신청 마감은 7월 25일이다.",
            "시험은 8월 2일 또는 3일이다.",
            "시험은 8월 2일 16:00부터 15:00까지 진행한다.",
        ):
            self.assertEqual(list(contextual_schedules([b(unclear)])), [])

    def test_table_rows_and_paragraph_pair(self):
        blocks=[b("신청 기간",table=1,row=1,column=1), b("4/2 ~ 4/8",table=1,row=1,column=2),
                b("제출 마감",paragraph=5), b("4월 20일 17:00",paragraph=6)]
        facts=list(contextual_schedules(blocks))
        self.assertEqual([f["schedule_type"] for f in facts],["신청 시작","신청 마감","제출 마감"])
        self.assertEqual([f["dates"][0]["day"] for f in facts],[2,8,20])
        self.assertEqual(facts[-1]["point_time"],"17:00")
        self.assertTrue(all(f["source_date"] is None for f in facts))

    def test_no_cross_row_page_or_section(self):
        for anchors in [({"table":1,"row":1,"column":1},{"table":1,"row":2,"column":2}),
                        ({"page":1,"bbox":[0,0,20,10]},{"page":2,"bbox":[25,0,20,10]}),
                        ({"section":1,"paragraph":1},{"section":2,"paragraph":2})]:
            self.assertEqual(list(contextual_schedules([b("시험일",**anchors[0]),b("4/2",**anchors[1])])),[])

    def test_columns_and_cancelled_dates(self):
        blocks=[b("시험일",table=2,row=1,column=1), b("신청 기간",table=2,row=1,column=2),
                b("9/11",table=2,row=2,column=1), b("8/2~8/8",table=2,row=2,column=2)]
        self.assertEqual([f["schedule_type"] for f in contextual_schedules(blocks)],
                         ["시험일","신청 시작","신청 마감"])
        for t in ("시험일 9/11 취소","시험일 9/11 14:00 15:00~","신청 기간 9/2 또는 9/4"):
            self.assertEqual(list(contextual_schedules([b(t)])),[])

    def test_label_date_and_time_in_consecutive_paragraphs(self):
        group=[b("시험일",paragraph=4), b("12월 3일",paragraph=5), b("10:00~11:30",paragraph=6)]
        facts=list(contextual_schedules(group))
        self.assertEqual([(p["start"],p["end"]) for p in facts],[("10:00","11:30")])
        self.assertEqual([x["block"] for x in facts[0]["evidence"]],[1,2,3])

    def test_excel_cells_and_text_line_boundaries(self):
        cells=[b("신청 기간",sheet="기간",cell="B3"),b("9/1~9/4",sheet="기간",cell="C3")]
        self.assertEqual(len(list(contextual_schedules(cells))),2)
        lines=[b("제출 마감",paragraph=1,line=1),b("12/3",paragraph=1,line=2)]
        self.assertEqual(len(list(contextual_schedules(lines))),1)
        lines[-1]["anchor"]={"paragraph":2,"line":4}
        self.assertEqual(list(contextual_schedules(lines)),[])
