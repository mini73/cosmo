"""Reconnect two UI trees to one restored, project-owned database. All inputs are synthetic."""
import hashlib
import json
import os
from pathlib import Path
import secrets
import socket
import subprocess
import sys
import tarfile
from tempfile import TemporaryDirectory
import time
from urllib.request import urlopen
from trial import HERE, BUNDLED_NODE, compose

BASE='650f3b0908c055a79516efc8beb492d19eb96295'
PRODUCT=HERE.parents[1]
OUT=HERE/'evidence/days/d24'


def run(source):
    old=json.loads((source/'old.json').read_text())
    expected=json.loads((HERE/'evidence/days/d20/historical.json').read_text())
    assert old['ids']==expected['ids'] and old['before']==expected['before']
    OUT.mkdir(parents=True,exist_ok=True)
    repo=subprocess.check_output(['git','rev-parse','--show-toplevel'],cwd=PRODUCT,text=True).strip()
    prefix=PRODUCT.relative_to(repo).as_posix()
    with TemporaryDirectory(dir='/private/tmp',prefix='cosmo-a-') as work:
        folder=Path(work)
        static=folder/'old-static'
        static.mkdir()
        archive=folder/'static.tar'
        subprocess.run(['git','archive','--output',str(archive),BASE+':'+prefix+'/app/static'],cwd=repo,check=True)
        with tarfile.open(archive) as tar:
            tar.extractall(static,filter='data')
        override=folder/'previous-ui.json'
        override.write_text(json.dumps({'services':{'product':{'volumes':[str(static)+':/srv/app/static:ro']}}}))
        with socket.socket() as sock:
            sock.bind(('127.0.0.1',0));port=sock.getsockname()[1]
        cfg=dict(project='cosmo-a-'+secrets.token_hex(8),port=port,origin='http://127.0.0.1:'+str(port),db_password=secrets.token_urlsafe(32),password=secrets.token_urlsafe(32),restartable=True)
        (folder/'trial.json').write_text(json.dumps(cfg))
        try:
            compose(cfg,'up','-d','--wait','--pull','never','db')
            restore="from pathlib import Path;from app.recovery import restore;ledger=Path('/tmp/ledger');ledger.write_text('[]');restore(Path('/snapshot'),ledger)"
            compose(cfg,'run','--rm','-T','--no-deps','-v',str(source.resolve()/'snapshot')+':/snapshot:ro','product','python','-c',restore)
            password_setup="from pathlib import Path;from app.bootstrap import issue_code;from app import web;web.HOST='127.0.0.1:18769';u='http://'+web.HOST;c=web.create_app().test_client();r=c.post('/setup',base_url=u,headers={'Origin':u},json={'code':issue_code(),'password':Path('/run/trial-owner').read_text()});assert r.status_code==200"
            # Mount a private, trial-only credential file.
            setup=folder/'setup'
            setup.write_text(cfg['password']);setup.chmod(0o600)
            compose(cfg,'run','--rm','-T','--no-deps','-v',str(setup)+':/run/trial-owner:ro','product','python','-c',password_setup)
            before=None
            report=[]
            for phase,tree in [('candidate',PRODUCT/'app/static'),('previous',static),('reconnected',PRODUCT/'app/static')]:
                args=['-f',str(override)] if phase=='previous' else []
                compose(cfg,*args,'up','-d','--pull','never','--no-deps','--force-recreate','product')
                until=time.monotonic()+45
                while time.monotonic()<until:
                    try:
                        with urlopen(cfg['origin'],timeout=2) as r:
                            if r.status==200:break
                    except OSError:time.sleep(.25)
                else:raise TimeoutError('Local product listener')
                sha=hashlib.sha256((tree/'brief.html').read_bytes()).hexdigest()
                subprocess.run(['node',str(HERE/'d24-browser.cjs'),str(folder),str(source/'old.json'),phase,sha,str(OUT)],env=dict(os.environ,NODE_PATH=str(BUNDLED_NODE)),check=True)
                row=json.loads((OUT/(phase+'.json')).read_text())
                current={k:row[k] for k in ['originals','version','generation','block','page','proposal','item','date','confirmed']}
                if before is not None:assert before==current
                before=current;report.append([phase,sha])
            assert report[0][1]==report[2][1]!=report[1][1]
            (OUT/'rollback.json').write_text(json.dumps(dict(previous=BASE,historicalProducer=expected['producer'],project=cfg['project'],sameRestoredDatabase=True,uiPhases=report,readback=before),indent=2)+'\n')
        finally:
            compose(cfg,'down','-v')


if __name__=='__main__':
    os.umask(0o077)
    archive=Path(sys.argv[1]).resolve()
    trusted=HERE/'evidence/days/d20/historical-fixture.tar.gz'
    if archive!=trusted: raise ValueError('Use the D20 synthetic evidence package')
    with TemporaryDirectory(dir='/private/tmp',prefix='cosmo-a-rollback-data-') as tmp:
        with tarfile.open(archive) as tar:tar.extractall(tmp,filter='data')
        run(Path(tmp)/'d20-transfer')
