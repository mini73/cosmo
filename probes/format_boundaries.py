"""Local G0 parser limits and public-page-shaped fixtures, with no external network."""
import functools
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import subprocess
from threading import Thread
from urllib.request import urlopen

class Silent(SimpleHTTPRequestHandler):
    def log_message(self,*args):
        pass

root=Path("/inputs")
server=ThreadingHTTPServer(("127.0.0.1",0),functools.partial(Silent,directory=str(root)))
thread=Thread(target=server.serve_forever,daemon=True)
thread.start()
try:
    for p in sorted(root.glob("*.html"))[:3]:
        with urlopen(f"http://127.0.0.1:{server.server_port}/{p.name}",timeout=3) as response:
            assert response.read()==p.read_bytes()
finally:
    server.shutdown()
    server.server_close()
    thread.join()
try:
    subprocess.run(["soffice","--headless","--convert-to","odt","--outdir","/tmp",
                    "/inputs/conversions/table-0.doc"],timeout=0.001,check=True)
except subprocess.TimeoutExpired:
    print("Synthetic URL snapshots 3/3; forced converter timeout detected")
else:
    raise AssertionError("timeout injection did not trigger")
