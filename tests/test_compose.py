import json
import subprocess
import unittest


class ComposeBoundary(unittest.TestCase):
    def test_single_loopback_listener_and_internal_network(self):
        config = json.loads(subprocess.check_output(
            ["docker", "compose", "config", "--format", "json"], text=True))
        services = config["services"]
        ports = services["loopback"]["ports"]
        self.assertEqual([(p["host_ip"], str(p["published"]), p["target"]) for p in ports],
                         [("127.0.0.1", "8765", 8080)])
        for name in ("web-api", "db", "worker"):
            self.assertFalse(services[name].get("ports"))
        self.assertTrue(config["networks"]["private"]["internal"])
