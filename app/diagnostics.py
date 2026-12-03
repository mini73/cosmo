import shutil
import tempfile
import psycopg
from .db import connect
from .core import capability_checks

def inspect():
    try:
        with tempfile.TemporaryFile(dir="/state") as fp:
            fp.write(b"ok")
            fp.flush()
        writable = True
    except OSError:
        writable = False
    schema = worker = parser = vector = published = False
    try:
        with connect() as db:
            schema = db.execute("SELECT id FROM owner WHERE id=1").fetchone() == (1,)
            beat = db.execute("SELECT pdf_tool_ready FROM heartbeat WHERE seen>now()-interval '16 seconds'").fetchone()
            worker, parser = bool(beat), bool(beat and beat[0])
            vector, has_catalog = db.execute("""SELECT EXISTS(SELECT 1 FROM pg_extension WHERE extname='vector'),
                                                to_regclass('public.search_passage') IS NOT NULL""").fetchone()
            if has_catalog:
                published = db.execute("SELECT EXISTS(SELECT 1 FROM search_passage)").fetchone()[0]
    except psycopg.Error:
        pass
    return {"schema":schema,"volume":writable,
            "space":shutil.disk_usage("/state").free >= 200*1024*1024,
            **capability_checks(worker, parser, vector, published)}
