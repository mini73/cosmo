import hashlib
import secrets
import sys
from .db import connect, initialize

def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()

def issue_code():
    code = secrets.token_urlsafe(24)
    with connect() as db:
        changed = db.execute("""UPDATE owner SET setup_hash=%s, expires=now()+interval '5 minutes',
            failures=0, blocked_until=NULL WHERE id=1 AND password IS NULL""",(digest(code),)).rowcount
        if not changed: raise SystemExit("소유자가 이미 등록되어 있습니다.")
    return code

if __name__ == "__main__":
    if sys.argv[1]=="init":
        initialize()
        from .reconcile import reconcile
        reconcile()
    elif sys.argv[1]=="setup-code":
        print(issue_code())
    elif sys.argv[1]=="status":
        from .core import readiness
        from .diagnostics import inspect
        import json
        print(json.dumps(readiness(inspect), ensure_ascii=False))
    elif sys.argv[1]=="worker":
        from .worker import work
        work()
