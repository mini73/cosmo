"""Repeat the frozen-corpus and browser checks on a new disposable Docker project."""
import json
import os
from pathlib import Path
import secrets
import socket
import subprocess
import sys
from tempfile import TemporaryDirectory
import time

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path.insert(0, str(HERE.parent))
import g1


def until(check, timeout):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        try:
            if check():
                return
        except OSError:
            pass
        time.sleep(1)
    raise TimeoutError("Trial did not become ready")


def main():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    project = "cosmo-v7-part2-" + secrets.token_hex(8)
    env = dict(os.environ, TRIAL_DB_PASSWORD=secrets.token_urlsafe(32), TRIAL_PORT=str(port))
    command = ["docker", "compose", "-p", project, "-f", str(HERE.parent/"v7_part1/compose.yaml"),
               "-f", str(HERE/"compose.yaml")]
    def compose(*args, capture=False):
        return subprocess.run(command+list(args), env=env, cwd=ROOT, check=True,
                              stdout=subprocess.PIPE if capture else None, text=True).stdout

    g1.base = f"http://127.0.0.1:{port}"
    def listening():
        with g1.client.open(g1.base+"/", timeout=1) as response:
            return response.status==200
    with TemporaryDirectory() as dirname:
        tmp=Path(dirname)
        try:
            compose("up","-d","--pull","never")
            until(listening,60)
            setup=compose("exec","-T","product","python","-m","app.bootstrap","setup-code",capture=True).strip()
            password=secrets.token_urlsafe(32)
            g1.call("/setup",dict(code=setup,password=password))
            for module in (["app.bootstrap","worker"],["app.semantic"]):
                compose("exec","-d","product","python","-m",*module)
            for suite in ("doc","image"):
                compose("exec","-T","parser","python3","/checks/formats.py",suite)
            gold=g1.main(password=password,root=ROOT/"generated",output=tmp/"scores.json")
            jar=next(handler.cookiejar for handler in g1.client.handlers if hasattr(handler,"cookiejar"))
            (tmp/"session").write_text(next(c.value for c in jar if c.name=="gyeol_session"))
            (tmp/"seed.json").write_text(compose("exec","-T","product","python","/checks/seed.py",capture=True))
            def indexed():
                rows=g1.call("/api/v1/search?q=classroom%20lecture")
                return not rows["semantic_limit"] and len(rows["similar"])>=10
            until(indexed,300)
            subprocess.run(["node",str(HERE/"map.cjs"),dirname,g1.base],check=True)
            rows=json.loads((tmp/"scores.json").read_text())
            print("정답 미달", [r["path"] for r in rows if not r["gold"]], flush=True)
            return 0 if gold else 2
        finally:
            compose("down","-v")


if __name__=="__main__":
    raise SystemExit(main())
