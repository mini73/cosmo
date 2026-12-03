import unittest
from unittest.mock import Mock
from policy import subscription_request


class SubscriptionTests(unittest.TestCase):
    def test_unconfirmed_or_denied_settings_do_not_send(self):
        for scope, included, credits_off, auto_off in [
            (False, True, True, True), (True, None, True, True),
            (True, False, True, True), (True, True, False, True),
            (True, True, True, None)
        ]:
            sender = Mock()
            with self.assertRaises(PermissionError):
                subscription_request(sender, "synthetic", scope, included, credits_off, auto_off)
            sender.assert_not_called()

    def test_quota_failure_stops_after_the_single_subscription_attempt(self):
        class SyntheticQuotaLimit(Exception):
            pass

        sender = Mock(side_effect=SyntheticQuotaLimit)
        with self.assertRaises(SyntheticQuotaLimit):
            subscription_request(sender, "synthetic", True, True, True, True)
        sender.assert_called_once_with("synthetic")
