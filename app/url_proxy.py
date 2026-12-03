"""Egress adapter. No credentials, cookies, state mounts or user-supplied headers."""
import base64
import json
import subprocess
import sys
from flask import Flask, jsonify, request
from .links import fetch_html, normalized

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = 65536


@app.post("/fetch")
def fetch():
    try:
        url = normalized(request.get_json()["url"])
        result = subprocess.run([sys.executable,"-m","app.url_proxy"],input=url.encode(),
                                capture_output=True,timeout=12,check=True)
        return app.response_class(result.stdout,mimetype="application/json")
    except (ValueError,KeyError,TypeError,subprocess.SubprocessError):
        return jsonify(error="공개 HTML을 확보하지 못했습니다."),422


if __name__=="__main__":
    raw, charset = fetch_html(sys.stdin.read())
    print(json.dumps({"raw":base64.b64encode(raw).decode(),"charset":charset}))
