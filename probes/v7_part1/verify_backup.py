from app.recovery import backup,digest
from app.db import connect
from app.assistant_api import ask,BLOCKED
from pathlib import Path
import json,subprocess,tempfile
folder=backup()
manifest=json.loads((folder/'manifest.json').read_text())
marker="윤년 과제".encode()
assert any(marker in f.read_bytes() for f in (folder/'originals').iterdir())
assert marker in (folder/'extraction.copy').read_bytes()
assert not {'owner','ai_permission'} & set(manifest['tables'])
with tempfile.TemporaryDirectory() as temp:
    root=Path(temp)
    def run(args):
        subprocess.run(args,cwd=root,stdin=subprocess.DEVNULL,check=True,capture_output=True)
    run(['openssl','req','-x509','-newkey','rsa:2048','-noenc','-keyout','key','-out','cert','-days','1','-subj','/CN=Synthetic'])
    run(['tar','-C',str(folder),'-cf',str(root/'snapshot.tar'),'.'])
    run(['openssl','cms','-encrypt','-binary','-aes-256-gcm','-outform','DER','-in','snapshot.tar','-out','copy.cms','cert'])
    assert marker not in (root/'copy.cms').read_bytes()
    run(['openssl','cms','-decrypt','-binary','-inform','DER','-in','copy.cms','-inkey','key','-out','decrypted.tar'])
    assert digest(root/'snapshot.tar')==digest(root/'decrypted.tar')
print('local plaintext originals+extraction, temporary CMS AES-256-GCM copy round-trip exact;',len(manifest['blobs']),'blobs;',len(manifest['tables']),'tables')
response,status=ask(connect,{},'ask')
assert status==403 and response['message']==BLOCKED
with connect() as db:
    assert db.execute('SELECT count(*) FROM ai_run').fetchone()[0]==0
print('AI held at local guard 403; 0 runs')
