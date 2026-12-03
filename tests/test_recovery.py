import unittest
from datetime import date,timedelta
from app.recovery_policy import keep_daily

class BackupPolicy(unittest.TestCase):
    def test_latest_seven_daily_and_four_weekly(self):
        today=date(2026,11,25)
        days=[today-timedelta(days=i) for i in range(70)]
        kept=keep_daily(days)
        self.assertTrue(set(days[:7])<=kept)
        self.assertEqual(4,len({d.isocalendar()[:2] for d in kept-set(days[:7])}))
        self.assertEqual(11,len(kept))
