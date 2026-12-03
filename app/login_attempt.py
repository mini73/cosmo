"""Short-lived OAuth attempt for a single local owner session."""
import base64
import hashlib
import secrets
from threading import Lock


class LoginAttempt:
    def __init__(self, session, now):
        self.session = session
        self.expires = now + 300
        self.state = secrets.token_urlsafe(32)
        self.nonce = secrets.token_urlsafe(32)
        self.verifier = secrets.token_urlsafe(48)
        self.challenge = base64.urlsafe_b64encode(
            hashlib.sha256(self.verifier.encode()).digest()).decode().rstrip("=")
        self._lock = Lock()

    def consume(self, session, state, now):
        with self._lock:
            if (not self.verifier or now >= self.expires or
                    not secrets.compare_digest(session, self.session) or
                    not secrets.compare_digest(state, self.state)):
                raise PermissionError("인증 시도가 만료되었거나 세션과 일치하지 않습니다.")
            verifier, self.verifier = self.verifier, None
            return verifier
