"""Replay one approval across a real database and web restart on a disposable volume-only trial."""
import hashlib
import json
import re
import subprocess
import sys
import time
from pathlib import Path
from urllib.request import Request, urlopen
from uuid import UUID, uuid4

from trial import HERE, compose

def run(folder, output):
    folder = folder.resolve(strict=True)
    assert folder.parent == Path('/private/tmp') and folder.name.startswith('cosmo-a-')
    cfg = json.loads((folder / 'trial.json').read_text())
    project, origin = cfg['project'], cfg['origin']
    assert re.fullmatch(r'cosmo-a-[0-9a-f]{16}', project) and cfg['restartable']
    assert origin == 'http://127.0.0.1:' + str(cfg['port']) and cfg['port'] != 8765
    for service, mount in [('product', '/state'), ('db', '/var/lib/postgresql/data')]:
        details = json.loads(subprocess.check_output(['docker', 'inspect', '--format', '{{json .Mounts}}', project+'-'+service+'-1']))
        assert any(m['Destination']==mount and m['Type']=='volume' and m['Name'].startswith(project+'_') for m in details)
    cookie = next(c['value'] for c in json.loads((folder/'session.json').read_text())['cookies'] if c['name']=='gyeol_session')
    def http(path, body=None):
        headers = {'Cookie':'gyeol_session='+cookie}
        data = None
        if body is not None:
            headers.update({'Origin':origin,'Content-Type':'application/json','X-CSRF-Token':http('/api/v1/status')[1]['csrf']})
            data = json.dumps(body).encode()
        with urlopen(Request(origin+path, data=data, headers=headers), timeout=10) as reply:
            value = reply.read()
            if 'application/json' in reply.headers.get('Content-Type',''):
                value = json.loads(value)
            return reply.status, value
    fixtures = json.loads((folder/'fixtures.json').read_text())
    source = str(UUID(fixtures['dated']))
    pid = str(UUID(fixtures['proposals'][source]))
    proposal = next(row for row in http('/api/v1/planner')[1]['proposals'] if row['id']==pid)
    assert proposal['state']=='discovered'
    original = '/api/v1/originals/'+source
    digest = hashlib.sha256(http(original)[1]).hexdigest()
    endpoint = '/api/v1/planner/proposals/'+pid+'/approve'
    body = {'key':str(uuid4()), 'revision':proposal['revision'], 'fields':proposal['draft']}
    before, first = http(endpoint,body)
    assert before==201
    item = str(UUID(first['item']))
    def rows():
        sql = f"SELECT count(*),count(DISTINCT a.item),count(DISTINCT i.id) FROM planner_approval a JOIN planner_item i ON a.item=i.id WHERE a.proposal='{pid}' AND i.id='{item}'"
        return compose(cfg,'exec','-T','db','psql','-XAt','-U','postgres','-c',sql,capture=True).strip()
    assert rows()=='1|1|1'
    compose(cfg, 'stop', 'product')
    compose(cfg, 'restart', 'db')
    until = time.monotonic()+45
    while time.monotonic()<until:
        try:
            if rows()=='1|1|1': break
        except subprocess.CalledProcessError:
            pass
        time.sleep(.25)
    else: raise TimeoutError('PostgreSQL did not restore the approval')
    compose(cfg,'start','product')
    until = time.monotonic()+45
    while time.monotonic()<until:
        try:
            if http('/api/v1/planner')[0]==200: break
        except OSError:
            pass
        time.sleep(.25)
    else: raise TimeoutError('The trial web listener did not recover')
    for worker in (['app.bootstrap','worker'],['app.semantic']):
        compose(cfg,'exec','-d','product','python','-m',*worker)
    after, repeated = http(endpoint,body)
    assert after==200 and repeated['item']==item and rows()=='1|1|1'
    receipt_status, receipt = http('/api/v1/planner/proposals/'+pid+'/actions/'+body['key'])
    assert receipt_status==200 and receipt['item']==item
    assert hashlib.sha256(http(original)[1]).hexdigest()==digest
    output.parent.mkdir(parents=True,exist_ok=True)
    result = dict(project=project, restarted=['PostgreSQL','Flask product'], proposal=pid, original=source,
                  itemBefore=item, itemAfter=repeated['item'], approvalRows=1, itemRows=1,
                  statuses=[before,after], receiptStatus=receipt_status, receiptItem=receipt['item'],
                  originalSHA256=digest, originalMatchesAfter=True)
    output.write_text(json.dumps(result,indent=2)+'\n')
    print('PASS PostgreSQL and web restart, same key returns the original item, original download matches')
if __name__=='__main__':
    run(Path(sys.argv[1]), Path(sys.argv[2]) if len(sys.argv)>2 else HERE/'evidence/d08/restart.json')
