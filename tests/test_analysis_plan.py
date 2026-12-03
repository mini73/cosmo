import unittest
from app.analysis_plan import call_limit, summary_focus, verified_schedules, table_positions
from app.planner_rules import validated_item


class AnalysisPlanTests(unittest.TestCase):
    def test_call_upper_bound_accounts_for_each_merge_level(self):
        self.assertEqual([call_limit(n, "summary") for n in (1,32,33,65,257)], [1,1,3,4,12])
        self.assertEqual(call_limit(65, "classify"), 3)

    def test_summary_uses_only_confirmed_document_kind(self):
        for kind, term in [('과제','의무'),('과제 안내','제출물'),('일정','마감'),('공지','대상'),
                           ('강의','개념'),('강의자료','조건')]:
            self.assertIn(term, summary_focus(kind))
        self.assertEqual(summary_focus("사용자 임의 설명"), summary_focus(""))

    def test_schedule_cannot_borrow_neighbor_date(self):
        text = "시험은 10월 19일 14:00부터 15:30까지 진행한다. 신청 마감은 10월 12일이다."
        src = dict(version="v",generation=1,block=8,text=text,anchor={"paragraph":3})
        cite = dict(version="v",generation=1,block=8,quote=text)
        event = dict(kind="시험일",month=10,day=19,year=None,start="14:00",end="15:30",block=8)
        facts = verified_schedules([src], [cite], [event])
        self.assertEqual(facts[0]["evidence"][0]["block"],8)
        for changes in (dict(day=12),dict(year=2028),dict(end="17:00"),dict(block=2)):
            self.assertEqual(verified_schedules([src],[cite],[dict(event,**changes)]),[])
        self.assertEqual(verified_schedules([src],[dict(cite,quote="10월 12일")],[event]),[])

    def test_pending_deadline_keeps_type(self):
        d=dict(title="접수 마감",kind="deadline")
        self.assertEqual(validated_item(d,pending_year=True)["kind"],"deadline")
        self.assertEqual(validated_item(d)["kind"],"task")

    def test_merged_heading_only_covers_proven_columns(self):
        blocks=[dict(text="접수 기간",anchor=dict(table=1,row=1,column=1),column_span=2),
                dict(text="마감",anchor=dict(table=1,row=2,column=2)),
                dict(text="10/12",anchor=dict(table=1,row=3,column=2)),
                dict(text="별도",anchor=dict(table=1,row=3,column=3))]
        positions=table_positions(blocks)
        self.assertEqual(positions[3]["headers"],[1,2])
        self.assertNotIn(1,positions[4]["headers"])

    def test_blank_row_ends_heading_scope(self):
        blocks = [dict(text="금액", anchor=dict(sheet="표",cell="B1")),
                  dict(text="별도 표", anchor=dict(sheet="표",cell="B5"))]
        self.assertEqual(table_positions(blocks)[2]["headers"], [])

    def test_calendar_period_uses_only_explicit_row_span(self):
        from app.calendar_table import calendar_periods
        def cell(row, col, text, **extra):
            return dict(text=text, anchor=dict(page=1, table="a", row=row, column=col), **extra)
        blocks = [cell(1,1,"월"), cell(1,2,"날짜"), cell(1,3,"업무"),
                  cell(2,1,"6",row_span=2), cell(2,2,"2~6"), cell(2,3,"교육 신청 기간"),
                  cell(3,2,"9~12"), cell(3,3,"결과 제출 기간"),
                  cell(4,2,"13~14"), cell(4,3,"별도 신청 기간")]
        facts = list(calendar_periods(blocks))
        self.assertEqual([(f["schedule_type"],f["dates"][0]["day"]) for f in facts],
                         [("신청 시작",2),("신청 마감",6),("제출 시작",9),("제출 마감",12)])
        self.assertTrue(all(f["source_date"] is None and f["start"] is None for f in facts))
        blocks[7]["confidence"] = 32
        blocks[5]["text"] += " 취소"
        self.assertEqual(list(calendar_periods(blocks)), [])
        blocks[3]["row_span"] = None
        self.assertEqual(list(calendar_periods(blocks)), [])

    def test_workbook_month_merge_is_limited_to_sheet_and_declared_rows(self):
        from app.calendar_table import calendar_periods
        blocks = []
        for sheet in ("학사", "행사"):
            for cell, value in (("A1","월"),("B1","날짜"),("C1","업무"),("A2","5"),
                                ("B3","4~9"),("C3","등록 기간"),("B4","11~12"),("C4","신청 기간")):
                blocks.append(dict(text=value, anchor=dict(sheet=sheet, cell=cell)))
        blocks.append(dict(text="", anchor=dict(sheet="학사", merged="A2:A3")))
        facts = list(calendar_periods(blocks))
        self.assertEqual([f["dates"][0]["day"] for f in facts], [4,9])
        self.assertTrue(all(e["anchor"]["sheet"]=="학사" for f in facts for e in f["evidence"]))

    def test_object_summary_and_array_schedule_from_model(self):
        from app.analysis_plan import normalize_answer
        from app.retrieval import supported_part
        src=[dict(version="v",generation=1,block=1,text="시험일 10월 19일",anchor={"line":1})]
        c=dict(version="v",generation=1,block=1,quote=src[0]["text"])
        summary=dict(status="supported",text={"제출물":["소스","보고서"]},citations=[c])
        self.assertEqual(normalize_answer("summary",src,summary)["text"],"제출물: 소스, 보고서")
        item=dict(kind="시험일",month=10,day=19,year=None,start=None,end=None,block=1)
        def normalize(entries):
            return normalize_answer("schedule",src,dict(status="supported",text=entries,citations=[c]))
        result=normalize([item])
        self.assertTrue(supported_part(src,result))
        self.assertEqual(result["schedules"],[item])
        self.assertNotEqual(normalize([dict(item,day=20)]).get("status"),"supported")
