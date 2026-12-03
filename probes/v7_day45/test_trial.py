"""Run with a synthetic identity in an offline container."""
import re
import unittest
from unittest.mock import Mock
from urllib.parse import parse_qs, urlsplit

from app.subscription import Connection
from trial import create_trial

BASE = "http://127.0.0.1:18767"


class TrialTests(unittest.TestCase):
    def setUp(self):
        self.now = 0
        self.provider = Mock()
        self.provider.authorization.return_value = "https://example.invalid/auth"
        self.provider.exchange.return_value = dict(token="first", refresh="fixture", plan=True, duration=1)
        self.provider.refresh.return_value = dict(token="second", refresh="rotated", plan=True, duration=2)
        self.provider.revoke.return_value = True
        self.link = Connection(self.provider, lambda: self.now)
        self.client = create_trial(self.link).test_client()

    def form(self, client):
        page = client.get("/", base_url=BASE)
        return {"csrf": re.search(r'name="csrf" value="([^"]+)"', page.text)[1]}

    def login(self):
        data = self.form(self.client)
        response = self.client.post("/start", base_url=BASE, headers={"Origin": BASE}, data=data)
        state = parse_qs(urlsplit(response.location).query)["state"][0]
        response = self.client.get("/auth/callback", base_url=BASE, query_string={
            "client_id": "synthetic", "code": "example", "state": state})
        self.assertEqual(response.status_code, 303)
        return self.form(self.client)

    def test_expired_access_can_be_renewed_and_revoked_once(self):
        form = self.login()
        self.now = 2
        for _ in range(2):
            response = self.client.post("/verify", base_url=BASE, headers={"Origin": BASE}, data=form)
            self.assertEqual(response.status_code, 303)
        self.assertIn("공식 철회 응답 확인", self.client.get("/", base_url=BASE).text)
        self.provider.refresh.assert_called_once()
        self.provider.revoke.assert_called_once_with(self.provider.refresh.return_value, "synthetic")

    def test_wrong_origin_missing_form_and_unbound_browser_are_rejected(self):
        form = self.login()
        for origin, data in [("https://example.invalid", form), (BASE, {})]:
            response = self.client.post("/verify", base_url=BASE, headers={"Origin": origin}, data=data)
            self.assertEqual(response.status_code, 403)
        other = self.client.application.test_client()
        response = other.post("/verify", base_url=BASE, data=self.form(other), headers={"Origin": BASE})
        self.assertEqual(response.status_code, 409)
        self.provider.refresh.assert_not_called()
        self.provider.revoke.assert_not_called()

    def test_failed_refresh_and_provider_revocation_are_reported_separately(self):
        form = self.login()
        self.provider.refresh.side_effect = ValueError()
        self.provider.revoke.return_value = False
        self.client.post("/verify", base_url=BASE, headers={"Origin": BASE}, data=form)
        text = self.client.get("/", base_url=BASE).text
        self.assertIn("구독 권한 갱신 미확인", text)
        self.assertIn("공식 철회 응답 미확인", text)
