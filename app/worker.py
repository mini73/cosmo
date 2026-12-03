import json
import shutil
import socket
import time
import psycopg
from pathlib import Path
from .planner import pending
from .db import connect
from .jobs import claim,finish

SOCKET="/ipc/parser.sock"


def parse(path,name,size,anchor=None,declared_mime=None):
    with socket.socket(socket.AF_UNIX) as sock:
        sock.settimeout(120)
        sock.connect(SOCKET)
        with sock.makefile("wb") as output:
            suffix=Path(name).suffix[1:].lower()
            header=dict(suffix=suffix,size=size,mime=declared_mime)
            if anchor is not None: header["anchor"]=anchor
            output.write(json.dumps(header).encode()+b"\n")
            with path.open("rb") as source: shutil.copyfileobj(source,output,1024*1024)
        sock.shutdown(socket.SHUT_WR)
        with sock.makefile("rb") as response:
            result=json.loads(response.read(10_000_001))
        return result


def work():
    while True:
        try:process_jobs()
        except (psycopg.OperationalError,psycopg.errors.DeadlockDetected):
            time.sleep(2)

def process_jobs():
    while True:
        with connect() as db:
            db.execute("SELECT pg_advisory_xact_lock_shared(901101,2)")
            pending(db)
            ready=Path(SOCKET).is_socket()
            db.execute("""INSERT INTO heartbeat(id,seen,pdf_tool_ready) VALUES(1,now(),%s)
                ON CONFLICT(id) DO UPDATE SET seen=now(),pdf_tool_ready=EXCLUDED.pdf_tool_ready""",(ready,))
            ticket=claim(db) if ready else None
            if ticket:
                sha,name,size,mime=db.execute("SELECT sha,name,size,declared_mime FROM original_version WHERE id=%s",(ticket[1],)).fetchone()
        if not ticket:
            time.sleep(1);continue
        try:
            result=parse(Path("/state/originals")/sha,name,size,declared_mime=mime)
        except (OSError,ValueError) as error:
            result=dict(status="failed",blocks=[],omissions=[str(error)[:240]],tool="worker/1")
        with connect() as db:
            db.execute("SELECT pg_advisory_xact_lock_shared(901101,2)")
            finish(db,ticket,result)
