import unittest
from app.core import capability_checks

class CapabilityTests(unittest.TestCase):
    def test_stale_worker_cannot_advertise_an_available_parser(self):
        self.assertFalse(capability_checks(False,True,True,True)["parser"])
        self.assertTrue(capability_checks(True,True,True,True)["parser"])

    def test_index_needs_both_extension_and_published_generation(self):
        self.assertFalse(capability_checks(True,False,True,False)["index"])
        self.assertTrue(capability_checks(True,False,True,True)["index"])
