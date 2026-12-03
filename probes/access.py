"""Isolated Compose smoke. Accept a synthetic owner setup code via stdin."""
import http.cookiejar
import json
import secrets
import sys
import urllib.error
import urllib.request
base = "http://127.0.0.1:8765"
jar = http.cookiejar.CookieJar()
client = urllib.request.build_opener(urllib.request.ProxyHandler({}),urllib.request.HTTPCookieProcessor(jar))
def call(path, expected, data=None, origin=base, csrf=None):
    headers = {"Content-Type":"application/json","Origin":origin}
    if csrf: headers["X-CSRF-Token"] = csrf
    req = urllib.request.Request(base+path, data=None if data is None else json.dumps(data).encode(),headers=headers)
    try: response = client.open(req, timeout=4)
    except urllib.error.HTTPError as err: response = err
    with response:
        assert response.status==expected,(path,response.status,expected)
        return json.loads(response.read())
password = secrets.token_urlsafe(24)
code = sys.stdin.readline().strip()
call("/api/v1/status",401)
call("/setup",403,{"code":"invalid","password":password})
call("/setup",200,{"code":code,"password":password})
call("/setup",403,{"code":code,"password":password})
call("/login",403,{"password":password},origin="http://example.invalid")
session=call("/login",200,{"password":password})
assert "checks" in call("/api/v1/status",200)
call("/lock",403,{})
call("/lock",200,{},csrf=session["csrf"])
call("/api/v1/status",401)
print("owner setup, replay, origin, lock, CSRF and protected diagnostics passed")
