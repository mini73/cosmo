import unittest
from app.planner_rules import suggestion,validated_item

class PlannerRules(unittest.TestCase):
    def test_filename_is_not_evidence(self):
        self.assertIsNone(suggestion([{"text":"자료 안내","anchor":{"line":1}}]))
    def test_no_date_invented_and_checks_are_grounded(self):
        proposal=suggestion([{"text":"실습 과제: 준비물 확인","anchor":{"line":1}},
                             {"text":"- 장비 연결\n- 결과 기록\n- 검토","anchor":{"line":2}}])
        self.assertIsNone(proposal["source_date"]); self.assertEqual(len(proposal["checks"]),3)
    def test_unrelated_meeting_date_is_not_a_deadline(self):
        facts=suggestion([{"text":"과제 안내\n설명회 2026-11-20\n마감 미기재"}])
        self.assertEqual(facts["dates"],[])

    def test_reject_end_before_start(self):
        with self.assertRaises(ValueError):
            validated_item({"title":"합성","kind":"event","date":"2026-12-04","start":"11:00","end":"10:00","checks":[]})

    def test_confirmation_uses_recorded_source_dates(self):
        from app.planner_rules import needs_confirmed_date
        for text, required in [("과제 안내",False), ("과제 제출 2월 29일",True),
                               ("과제 제출 2028-02-29",False), ("과제 제출 2026-02-29",False)]:
            with self.subTest(text=text):
                self.assertEqual(needs_confirmed_date(suggestion([{"text":text}])),required)

    def test_approval_calendar_validation(self):
        base={"title":"합성 마감","kind":"deadline","checks":[]}
        undated=validated_item(dict(base,date=""))
        self.assertEqual((undated["date"],undated["kind"]),(None,"task"))
        self.assertEqual(validated_item(dict(base,date="2028-02-29"))["date"],"2028-02-29")
        for value in ("2027-02-29","2028-02-30","12/04"):
            with self.subTest(value=value), self.assertRaises(ValueError):
                validated_item(dict(base,date=value))

    def test_exam_heading_retains_only_the_source_date(self):
        from app.planner_rules import needs_confirmed_date, review_references
        for line, expected in [("10월 29일 시험 대비 · 가독성 재검토 2차", None),
                               ("4월 7일 중간시험 대비", None),
                               ("2028-02-29 기말 시험 대비", "2028-02-29")]:
            with self.subTest(line=line):
                block = {"text":line, "anchor":{"line":1}}
                facts = suggestion([block])
                self.assertEqual((facts["domain"],facts["kind"],facts["source_date"]),("공부","task",expected))
                self.assertEqual(needs_confirmed_date(facts),expected is None)
                self.assertEqual(review_references(facts, lambda n: block)[0]["quote"],line)

    def test_unrelated_or_invalid_exam_dates_do_not_create_a_task(self):
        for line in ("3월 40일 시험 대비", "2027-02-29 시험 대비", "11월 4일 자료 발행 · 시험 대비",
                     "기출 예시: 3월 7일 시험 대비", "4월 7일 시험 대비 취소",
                     "3월 7일 시험 대비 · 일정 미정", "5월 2일 시험 대비책 검토", "3월 7일\n시험 대비"):
            with self.subTest(line=line):
                self.assertIsNone(suggestion([{"text":line}]))

    def test_exam_schedule_in_one_source_line(self):
        from app.planner_rules import needs_confirmed_date, review_references
        text = "시험 10/19(월) 14:00–15:30범위 1–4장(7주차까지)방식 LMS 대면, 노트북 금지"
        block = {"text":text,"anchor":{"line":2}}
        facts = suggestion([block])
        self.assertTrue(needs_confirmed_date(facts))
        self.assertEqual((facts["source_date"],facts["start"],facts["end"]), (None,"14:00","15:30"))
        self.assertEqual(review_references(facts,lambda n:block)[0]["quote"],text)
        dated = suggestion([{"text":"기말고사: 2028년 2월 29일"}])
        self.assertEqual((dated["source_date"],dated["start"],dated["end"]),("2028-02-29",None,None))

    def test_exam_schedule_requires_unambiguous_evidence(self):
        for text in ("시험 2/30", "시험 3/7 취소", "예시: 시험 3/7", "시험 3/7 13:00–12:00",
                     "시험 3/7 25:00–26:00","시험 3/7 14:00–15:30 또는 16:00–17:30",
                     "시험 후기 3/7", "시험\n10/19(월) 14:00–15:30"):
            with self.subTest(text=text):
                self.assertIsNone(suggestion([{"text":text}]))
