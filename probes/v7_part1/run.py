"""Run only against a new synthetic Docker project. Requires local images and Playwright."""
import os
from pathlib import Path
import secrets
import socket
import subprocess
import time
from urllib.request import urlopen

HERE = Path(__file__).resolve().parent


def main():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    project = "cosmo-v7-trial-" + secrets.token_hex(8)
    env = dict(os.environ, TRIAL_PROJECT=project, TRIAL_PORT=str(port),
               TRIAL_OWNER_PASSWORD=secrets.token_urlsafe(24),
               TRIAL_DB_PASSWORD=secrets.token_urlsafe(32))
    compose = ["docker", "compose", "-p", project, "-f", str(HERE / "compose.yaml")]

    def run(command):
        subprocess.run(command, env=env, cwd=HERE, check=True)

    try:
        run([*compose, "up", "-d", "--pull", "never"])
        # The Flask listener comes up after DB initialization.
        deadline = time.monotonic() + 45
        while True:
            try:
                with urlopen(f"http://127.0.0.1:{port}/", timeout=1):
                    break
            except OSError:
                if time.monotonic() >= deadline:
                    raise
                time.sleep(.25)
        run([*compose, "exec", "-d", "product", "python", "-m", "app.bootstrap", "worker"])
        run(["node", "browser.cjs"])
        run([*compose, "exec", "-T", "product", "python", "/trial/verify_backup.py"])
    finally:
        run([*compose, "down", "-v"])


if __name__ == "__main__":
    main()
