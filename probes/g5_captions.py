"""Synthetic provider double, actual Flask intake and PostgreSQL. No remote requests."""
from flask import Flask
from app.db import connect
from app.link_store import register_links
from app.links import caption_snapshot

raw = b"WEBVTT\n\n00:00.000 --> 00:01.500\nSynthetic text"
calls=[]
def fetch(url):
    calls.append(url)
    if "missing" in url:raise ValueError("synthetic access denial")
    return raw,"제공 자막",caption_snapshot(raw.decode())
app=Flask(__name__)
register_links(app,lambda:None,connect,fetch=fetch)
c=app.test_client()
url="https://example.invalid/lesson.vtt"
assert c.post("/api/v1/links",json={"url":url}).status_code==403 and not calls
r=c.post("/api/v1/links",json={"url":url,"caption_rights":True}).json
path="/api/v1/links/"+r["id"]
copy=c.get(path+"/copies/"+str(r["revision"]))
assert copy.data==raw and "snapshot.vtt" in copy.headers["Content-Disposition"]
assert c.post(path+"/retry",json={}).status_code==403 and calls==[url]
missing=c.post("/api/v1/links",json={"url":"https://example.invalid/missing.srt","caption_rights":True}).json
assert missing["state"]=="링크 전용" and missing["error"]
print("permission required before fetch/retry; original caption bytes and source retained; missing caption falls back to link")
