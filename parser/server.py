import json
import os
import re
import signal
import socketserver
import subprocess
import tempfile
from pathlib import Path

SOCKET="/ipc/parser.sock"


class Handler(socketserver.StreamRequestHandler):
    def handle(self):
        self.request.settimeout(20)
        try:
            header=json.loads(self.rfile.readline(1024))
            suffix=header["suffix"]
            size=header["size"]
            if not re.fullmatch("[a-z0-9]{1,12}",suffix) or not 0<=size<=200_000_000:
                raise ValueError("입력 명세 오류")
            with tempfile.TemporaryDirectory() as tmp:
                file=Path(tmp)/("input."+suffix)
                with file.open("wb") as output:
                    remaining=size
                    while remaining:
                        chunk=self.rfile.read(min(1<<20,remaining))
                        if not chunk: raise ValueError("입력이 중단되었습니다.")
                        remaining-=len(chunk);output.write(chunk)
                args=["python3","-m","parser.extract",str(file),header.get("mime") or ""]
                if "anchor" in header:
                    args=["python3","-m","parser.preview",str(file),json.dumps(header["anchor"])]
                proc=subprocess.Popen(args,stdout=subprocess.PIPE,
                                      stderr=subprocess.DEVNULL,start_new_session=True,
                                      env=dict(os.environ,HOME=tmp,TMPDIR=tmp))
                try:
                    raw,_=proc.communicate(timeout=100)
                except subprocess.TimeoutExpired:
                    os.killpg(proc.pid,signal.SIGKILL);proc.communicate()
                    raise ValueError("100초 추출 한도 초과")
                if proc.returncode or len(raw)>10_000_000: raise ValueError("격리 추출기 실패 또는 출력 한도 초과")
                self.wfile.write(raw)
        except (OSError,ValueError,KeyError,TypeError) as error:
            self.wfile.write(json.dumps(dict(status="failed",blocks=[],omissions=[str(error)[:160]],tool="parser/1")).encode())


if __name__=="__main__":
    Path(SOCKET).unlink(missing_ok=True)
    with socketserver.UnixStreamServer(SOCKET,Handler) as server:
        os.chmod(SOCKET,0o660)
        server.serve_forever()
