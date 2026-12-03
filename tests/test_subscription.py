import unittest
from urllib.parse import urlsplit,parse_qs
from app.subscription import Connection

class Provider:
    def authorization(self): return "https://auth.openai.com/oauth/authorize"
    def exchange(self, code, client, verifier, nonce):
        assert code=="code" and client=="issued" and nonce and verifier
        return {"token":"test","refresh":"fake","duration":60,"plan":True}
    def revoke(self, credentials, client): pass

class SubscriptionTests(unittest.TestCase):
    def setUp(self):
        self.now=0
        self.link=Connection(Provider(),lambda:self.now)
    def start(self):
        return parse_qs(urlsplit(self.link.start("owner")).query)
    def test_bound_callback_retry_and_expiry(self):
        q=self.start()
        self.assertEqual(q["code_challenge_method"],["S256"])
        args=dict(state=q["state"][0],client_id="issued",code="code")
        with self.assertRaises(ValueError):self.link.finish("other",args)
        self.link.finish("owner",args)
        self.assertTrue(self.link.status()["connected"])
        self.assertNotIn("token",self.link.status())
        with self.assertRaises(ValueError):self.link.finish("owner",args)
        self.now=61
        self.assertFalse(self.link.status()["connected"])
    def test_provider_failure_is_reported_and_consumes_pending_login(self):
        state=self.start()["state"][0]
        with self.assertRaises(ValueError):
            self.link.finish("owner",{"state":state,"error":"server_error"})
        self.assertFalse(self.link.status()["connected"])
        with self.assertRaises(ValueError):
            self.link.finish("owner",{"state":state,"client_id":"issued","code":"code"})

    def test_cancel_superseded_and_disconnect(self):
        old=self.start();new=self.start()
        with self.assertRaises(ValueError):self.link.finish("owner",{"state":old["state"][0]})
        self.link.finish("owner",{"state":new["state"][0],"error":"access_denied"})
        self.assertFalse(self.link.status()["connected"])
        q=self.start();self.link.disconnect()
        with self.assertRaises(ValueError):self.link.finish("owner",{"state":q["state"][0]})

    def test_stable_host_across_login_and_legacy_registration(self):
        from pathlib import Path
        from tempfile import TemporaryDirectory
        from uuid import UUID
        with TemporaryDirectory() as folder:
            registration = Path(folder) / "client"
            link = Connection(Provider(), registration=registration)
            first = parse_qs(urlsplit(link.start("owner")).query)
            self.assertEqual(first["agent_name_hint"], ["Cosmo"])
            host = first["ext_agent_host_id"][0]
            self.assertEqual(UUID(host).urn, host)
            self.assertEqual(UUID(host).version, 4)
            registration.write_text("legacy-client")
            restarted = Connection(Provider(), registration=registration)
            later = parse_qs(urlsplit(restarted.start("owner")).query)
            self.assertEqual(later["ext_agent_host_id"], [host])
            self.assertEqual(later["client_id"], ["legacy-client"])
            self.assertNotIn("agent_name_hint", later)
            self.assertNotEqual(self.start()["ext_agent_host_id"], [host])

    def test_renewal_replaces_credentials_and_revokes_replacement(self):
        from unittest.mock import Mock
        self.link.finish("owner", {"state": self.start()["state"][0], "client_id":"issued", "code":"code"})
        replacement = dict(token="second", refresh="rotated", duration=100, plan=False)
        self.link.provider.refresh = Mock(return_value=replacement)
        self.link.provider.revoke = Mock(return_value=True)
        result = self.link.renew()
        self.assertTrue(result["connected"])
        self.assertFalse(result["plan_granted"])
        self.assertNotIn("token", result)
        self.assertTrue(self.link.disconnect()["revoked"])
        self.link.provider.revoke.assert_called_once_with(replacement, "issued")
