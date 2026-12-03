import unittest
from app.planner_rules import review_references, suggestion

class ReviewEvidence(unittest.TestCase):
    def test_date_cites_deadline_line_not_intro_or_page_number(self):
        blocks = [{"text":"과제 안내"}, {"text":"부록"}, {"text":"제출 기한은 12월 4일까지.", "anchor":{"page":2}}]
        facts = suggestion(blocks)
        lookup = dict(enumerate(blocks, 1)).get
        self.assertEqual(review_references(facts, lookup), [
            {"block":3, "page":2, "quote":"제출 기한은 12월 4일까지."}])
        self.assertEqual(review_references(facts, lambda n: blocks[0]), [None])
        facts["dates"][0].pop("block")
        self.assertEqual(review_references(facts, lookup), [None])

    def test_undated_saved_quote_must_match(self):
        facts = {"evidence":[{"block":2,"quote":"회의 결정"}]}
        self.assertEqual(review_references(facts, lambda n: {"text":"다른 문구"}), [None])
        self.assertEqual(review_references(facts, lambda n: {"text":"회의 결정 사항"})[0]["block"], 2)
