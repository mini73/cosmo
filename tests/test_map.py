import unittest
from app.map_rules import memberships,coordinate

class MapRules(unittest.TestCase):
    def test_same_id_can_belong_to_two_paths(self):
        self.assertEqual(memberships({"classification":["학교","개인"],"courses":["네트워크 보안"]}),[["학교","네트워크 보안"],["개인","네트워크 보안"]])
        self.assertEqual(memberships({}),[["미분류"]])
    def test_layout_is_stable_across_reads(self):
        self.assertEqual(coordinate("first",1),coordinate("first",1))
        self.assertNotEqual(coordinate("first",1),coordinate("first",2))
