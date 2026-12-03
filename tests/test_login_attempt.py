import base64
import hashlib
import unittest
from app.login_attempt import LoginAttempt


class LoginAttemptTests(unittest.TestCase):
    def test_session_match_expiry_and_single_use(self):
        attempt = LoginAttempt("session-a", 100)
        self.assertNotEqual(attempt.state, attempt.nonce)
        verifier = attempt.verifier
        expected = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip("=")
        self.assertEqual(attempt.challenge, expected)
        for session, state in [("session-b", attempt.state), ("session-a","wrong")]:
            with self.assertRaises(PermissionError):
                attempt.consume(session,state,101)
        self.assertEqual(attempt.consume("session-a", attempt.state,101),verifier)
        with self.assertRaises(PermissionError):
            attempt.consume("session-a",attempt.state,102)
        expired = LoginAttempt("session-a",0)
        with self.assertRaises(PermissionError):
            expired.consume("session-a",expired.state,301)
