"""Restore the actual pre-deletion snapshot on an empty disposable PostgreSQL volume."""
import hashlib
import os
import json
from pathlib import Path
import secrets
import sys
from tempfile import TemporaryDirectory
from zipfile import ZipFile

from trial import HERE, compose


def run(folder,with_ledger=False):
    cfg=json.loads((folder/'trial.json').read_text())
    assert folder.resolve().parent==Path('/private/tmp') and cfg['restartable']
    days=Path(os.environ.get('COSMO_DAYS',HERE/'evidence/days'))
    report=days/'d18'
    backup=json.loads((report/'backup.json').read_text())
    values={f['id']:f['sha256'] for f in backup['originals']}
    with ZipFile(folder/'d18-export.zip') as archive:
        files={hashlib.sha256(archive.read(n)).hexdigest() for n in archive.namelist() if not n.endswith('/')}
        assert set(values.values())<=files
    erased=[]
    if with_ledger:
        ledger=compose(cfg,'exec','-T','db','psql','-XAt','-U','postgres','-c','SELECT id FROM deleted_source ORDER BY id',capture=True)
        erased=ledger.splitlines()
        assert backup['originals'][1]['id'] in erased and backup['originals'][0]['id'] not in erased
    target={**cfg,'project':'cosmo-a-'+secrets.token_hex(8),'db_password':secrets.token_urlsafe(24)}
    with TemporaryDirectory() as tmp:
        snapshot=Path(tmp)/'snapshot'
        compose(cfg,'cp','product:/state/backups/'+backup['point'],str(snapshot))
        try:
            compose(target,'up','-d','--wait','--pull','never','db')
            code="""from pathlib import Path
import json,hashlib,sys
from app.recovery import restore
from app.db import connect
ledger=Path('/tmp/ledger');ledger.write_text(sys.argv[2])
src=Path('/snapshot')
restore(src,ledger)
manifest=json.loads((src/'manifest.json').read_text())
with connect() as db:
    actual={str(i):sha for i,sha in db.execute('SELECT id,sha FROM original_version')}
erased=json.loads(sys.argv[2])
for i,sha in json.loads(sys.argv[1]).items():
    if i in erased:assert i not in actual and not (Path('/state/originals')/sha).exists()
    else:assert actual[i]==sha
with connect() as db:
    for i in erased:assert db.execute('SELECT state FROM deletion_job WHERE target=%s',(i,)).fetchone()==('done',)
for sha in actual.values():assert hashlib.sha256((Path('/state/originals')/sha).read_bytes()).hexdigest()==sha
print(json.dumps(dict(originalRows=len(actual),blobFiles=len(manifest['blobs']),allHashesMatch=True)))"""
            result=compose(target,'run','--rm','--no-deps','-T','-v',str(snapshot)+':/snapshot:ro','product','python','-c',code,json.dumps(values),json.dumps(erased),capture=True)
            proof=json.loads(result.strip().splitlines()[-1])
            destination=days/'d20/restore-ledger.json' if with_ledger else report/'restore-before-erase.json'
            destination.write_text(json.dumps(dict(**proof,point=backup['point'],exportOriginalsVerified=2,erasureLedgerApplied=len(erased)),indent=2)+'\n')
            print(proof)
        finally:
            compose(target,'down','-v')


if __name__=='__main__':
    run(Path(sys.argv[1]),sys.argv[2:]==["--ledger"])
