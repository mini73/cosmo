from app.link_store import retrieve
try:
    retrieve("http://127.0.0.1/")
except ValueError:
    print("internal target blocked by isolated egress adapter")
else:
    raise AssertionError("expected denial")
