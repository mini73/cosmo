"""Generate a snapshot with the historical writer and restore it with current product code."""
import json
from pathlib import Path
import secrets
import subprocess
import sys
import tarfile
from tempfile import TemporaryDirectory

from trial import HERE, compose

OLD='a03ddc437b17730c4a14fd6bc87cf18b6d09a2a6'


def run(folder):
    cfg=json.loads((folder/'trial.json').read_text())
    assert folder.resolve().parent==Path('/private/tmp') and cfg['restartable']
    data=folder/'d20-transfer'
    data.mkdir(exist_ok=True,mode=0o700)
    if any(data.iterdir()) and not (data/'old.json').is_file():
        raise ValueError('Incomplete synthetic snapshot, preserve before retry')
    with TemporaryDirectory() as tmp:
        app=Path(tmp)/'app'
        app.mkdir()
        prefix=subprocess.check_output(['git','rev-parse','--show-prefix'],cwd=HERE.parents[1],text=True).strip()
        archive=Path(tmp)/'app.tar'
        repo=subprocess.check_output(['git','rev-parse','--show-toplevel'],cwd=HERE.parents[1],text=True).strip()
        subprocess.run(['git','archive','--output',str(archive),OLD+':'+prefix+'app'],cwd=repo,check=True)
        with tarfile.open(archive) as tar:
            tar.extractall(app,filter='data')
        assert (app/'db.py').is_file()
        for mode in (['verify'] if (data/'old.json').is_file() else ['make','verify']):
            trial={**cfg,'project':'cosmo-a-'+secrets.token_hex(8),'db_password':secrets.token_urlsafe(24)}
            try:
                compose(trial,'up','-d','--wait','--pull','never','db')
                mounts=['-v',str(HERE/'d20-data.py')+':/trial/check.py:ro','-v',str(data)+':/transfer'+('' if mode=='make' else ':ro')]
                if mode=='make':
                    mounts+=['-v',str(app)+':/srv/app:ro']
                raw=compose(trial,'run','--rm','-T','--no-deps',*mounts,'product','python','/trial/check.py',mode,capture=True)
                if mode=='verify':
                    result=json.loads(raw.strip().splitlines()[-1])
            finally:
                compose(trial,'down','-v')
    assert 'map_relation_snapshot' not in json.loads((data/'snapshot/manifest.json').read_text())['tables']
    (HERE/'evidence/days/d20/historical.json').write_text(json.dumps(dict(producer=OLD,missingInHistoricalFormat='map_relation_snapshot',**result),ensure_ascii=False,indent=2)+'\n')


if __name__=='__main__':
    run(Path(sys.argv[1]))
