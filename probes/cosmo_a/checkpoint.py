"""Archive the versioned and unignored Cosmo tree and verify a separate local restore."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import tarfile
import tempfile

ROOT = Path(__file__).resolve().parents[2]
STORE = ROOT.parent / 'Cosmo-checkpoints'
PYTHON_MODULES = ['login_attempt','planner','permission','map','retrieval','review_evidence',
                  'intake','office_copy','originals','watch']

def sha(file):
    return hashlib.sha256(file.read_bytes()).hexdigest()

def git(*args):
    return subprocess.check_output(['git',*args],cwd=ROOT)

def create(label):
    if not re.fullmatch(r'[a-z0-9][a-z0-9-]{1,50}',label):
        raise ValueError('Use a unique checkpoint name.')
    paths=sorted({Path(os.fsdecode(p)) for p in git('ls-files','--cached','--others','--exclude-standard','-z','--','.').split(b'\0') if p})
    assert all(not p.is_absolute() and '..' not in p.parts and p.parts[0] not in {'secrets','private','runtime','.git'} for p in paths)
    files={str(p):sha(ROOT/p) for p in paths if (ROOT/p).is_file()}
    deleted=[str(p) for p in paths if not (ROOT/p).exists()]
    STORE.mkdir(exist_ok=True,mode=0o700)
    dest=STORE/label
    if dest.exists():raise FileExistsError(dest)
    with tempfile.TemporaryDirectory(dir=STORE,prefix='.preparing-') as staging:
        stage=Path(staging)/label
        stage.mkdir(mode=0o700)
        archive=stage/'gyeol.tar.gz'
        with tarfile.open(archive,'w:gz',compresslevel=4) as t:
            for name in files:t.add(ROOT/name,arcname=name,recursive=False)
        with tempfile.TemporaryDirectory(dir='/private/tmp',prefix='cosmo-restore-') as temporary:
            work=Path(temporary)
            subprocess.run(['git','init','-q',temporary],check=True)
            with tarfile.open(archive) as t:t.extractall(work,filter='data')
            assert all(sha(work/f)==digest for f,digest in files.items())
            unit=['node','--test',*sorted(str(f.relative_to(work)) for f in (work/'tests').glob('*.test.mjs')),'probes/cosmo_a/d03-motion.test.mjs']
            result=subprocess.check_output(unit,cwd=work,text=True)
            node=int(re.search(r'# pass (\d+)',result)[1])
            python=subprocess.run(['python3','-B','-m','unittest',*['tests/test_'+n+'.py' for n in PYTHON_MODULES]],cwd=work,capture_output=True,text=True,check=True)
            tests=int(re.search(r'Ran (\d+) tests',python.stderr)[1])
        info=dict(commit=git('rev-parse','HEAD').decode().strip(),files=files,deleted=deleted,
                  sha256=sha(archive),restored=len(files),node=node,python=tests)
        (stage/'manifest.json').write_text(json.dumps(info,indent=2)+'\n')
        (stage/'changes.txt').write_bytes(git('status','--short','--untracked-files=all','--','.'))
        stage.rename(dest)
    print(dest,info['sha256'],len(files),'files, restored tests',node,tests)

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('label')
    create(parser.parse_args().label)
