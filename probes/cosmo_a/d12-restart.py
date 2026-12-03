"""Interrupt the disposable extraction worker after claim and verify recovery of the same original."""
import hashlib
import json
import sys
import time
from pathlib import Path
from urllib.request import Request, urlopen
from uuid import UUID

from trial import HERE, compose


def main(folder):
    cfg = json.loads((folder / 'trial.json').read_text())
    assert cfg['restartable'] and folder.resolve().parent == Path('/private/tmp')
    assert cfg['origin'] == f"http://127.0.0.1:{cfg['port']}" and cfg['port'] != 8765
    cookies = json.loads((folder / 'session.json').read_text())['cookies']
    headers = {'Cookie': 'gyeol_session='+next(row['value'] for row in cookies if row['name']=='gyeol_session')}

    def get(endpoint):
        with urlopen(Request(cfg['origin']+endpoint, headers=headers),timeout=8) as reply:
            return reply.read()

    source = next(f for f in json.loads(get('/api/v1/collection'))['files'] if f['name']=='D12-note.txt')
    version = str(UUID(source['version']))
    original = '/api/v1/originals/'+version
    digest = hashlib.sha256(get(original)).hexdigest()
    csrf = json.loads(get('/api/v1/status'))['csrf']
    query = f"SELECT status,generation FROM extract_job WHERE version='{version}'"
    def state():
        return compose(cfg,'exec','-T','db','psql','-XAt','-U','postgres','-c',query,capture=True).strip()
    def wait(wanted,seconds):
        until=time.monotonic()+seconds
        while time.monotonic()<until:
            if state()==wanted:
                return
            time.sleep(.5)
        raise TimeoutError(wanted)
    initial=state()
    assert initial.startswith('ready|'),initial
    generation=int(initial.split('|')[1])+1
    compose(cfg,'pause','parser')
    try:
        req=Request(cfg['origin']+'/api/v1/extractions/'+version+'/reprocess',data=b'{}',
                    headers={**headers,'Origin':cfg['origin'],'Content-Type':'application/json','X-CSRF-Token':csrf})
        with urlopen(req,timeout=8) as reply:
            assert reply.status in (200,202)
        wait(f'running|{generation}',20)
        started=time.monotonic()
        compose(cfg,'restart','product')
    finally:
        compose(cfg,'unpause','parser')
    for command in (['app.bootstrap','worker'],['app.semantic']):
        compose(cfg,'exec','-d','product','python','-m',*command)
    wait(f'ready|{generation}',180)
    assert hashlib.sha256(get(original)).hexdigest()==digest
    result={'version':version,'sha256':digest,'before':initial,'atInterruption':f'running|{generation}',
            'after':state(),'elapsedSeconds':round(time.monotonic()-started,2),'sameOriginal':True}
    (HERE/'evidence/days/d12/worker-restart.json').write_text(json.dumps(result,indent=2)+'\n')
    print(result)


if __name__=='__main__':
    main(Path(sys.argv[1]))
