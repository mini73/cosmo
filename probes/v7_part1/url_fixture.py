from flask import Flask,request,abort
import base64
app=Flask(__name__)
@app.post('/fetch')
def fetch():
    if request.json['url'] != 'https://cosmo.example/synthetic':abort(400)
    return dict(raw=base64.b64encode(b'<title>Synthetic</title><p>Fixture only</p>').decode(),charset='utf8')
app.run(host='0.0.0.0',port=8080)
