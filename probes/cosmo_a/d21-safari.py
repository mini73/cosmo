"""Request a temporary native Safari automation session under the user's current settings."""
import json
from pathlib import Path
import socket,subprocess,sys,time
from urllib.request import Request,urlopen
from urllib.error import HTTPError

folder=Path(sys.argv[1])
cfg=json.loads((folder/'trial.json').read_text())
assert folder.resolve().parent==Path('/private/tmp') and cfg['origin']==f"http://127.0.0.1:{cfg['port']}" and cfg['port']!=8765
dest=Path(__file__).parent/'evidence/days/d21/native-safari.json'
with socket.socket() as sock:
    sock.bind(('127.0.0.1',0));port=sock.getsockname()[1]
driver=subprocess.Popen(['/usr/bin/safaridriver','-p',str(port)],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
def call(verb,path,body=None):
    req=Request(f'http://127.0.0.1:{port}'+path,method=verb,data=json.dumps(body).encode() if body is not None else None,headers={'Content-Type':'application/json'})
    with urlopen(req,timeout=12) as response:return json.load(response)['value']
session=None
report={'voiceOverRunning':subprocess.run(['pgrep','-x','VoiceOver'],stdout=subprocess.DEVNULL).returncode==0}
try:
    for i in range(30):
        try:call('GET','/status');break
        except OSError:time.sleep(.15)
    result=call('POST','/session',{'capabilities':{'alwaysMatch':{'browserName':'safari'}}})
    session='/session/'+result['sessionId'];report['browserVersion']=result['capabilities']['browserVersion']
    call('POST',session+'/url',{'url':cfg['origin']})
    def js(source):return call('POST',session+'/execute/sync',{'script':source,'args':[]})
    report['gateHeading']=js("return document.querySelector('#gate-title').textContent")
    report['lockedContentHidden']=js("return document.querySelector('#collection').hidden")
    assert report['gateHeading']=='Cosmo' and report['lockedContentHidden']
    report['realSafariGate']=True
except HTTPError as ex:
    error=json.load(ex)['value'];report.update(realSafariGate=False,error=error.get('error'),reason=error.get('message','')[:400])
except OSError as ex:
    report.update(realSafariGate=False,reason=str(ex))
finally:
    if session:call('DELETE',session)
    driver.terminate();driver.wait(timeout=5)
    dest.write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n')
print(report)
