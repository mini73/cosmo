"""Run D23 on disposable stacks. Keep D01 identities, traces and success status for each suite."""
import argparse
import json
import os
from pathlib import Path
import subprocess
import sys
from trial import BUNDLED_NODE, HERE

OUT=HERE/'evidence/days/d23'
PRODUCT=HERE.parents[1]
PYTHON=[sys.executable,'-Bu']


def run(name,cmd):
    OUT.mkdir(parents=True,exist_ok=True)
    trace=OUT/(name+'.jsonl')
    trace.write_text('')
    (OUT/(name+'.status')).unlink(missing_ok=True)
    env=dict(os.environ,NODE_PATH=str(BUNDLED_NODE),NODE_OPTIONS='--require="'+str(HERE/'d23-trace.cjs')+'"',
             COSMO_INVENTORY=str(PRODUCT/'D01-controls.md'),COSMO_CONTROL_TRACE=str(trace),
             COSMO_SUITE=name,COSMO_DAYS=str(OUT/'replay'))
    with (OUT/(name+'.log')).open('w') as log:
        code=subprocess.run([str(x) for x in cmd],cwd=PRODUCT,env=env,stdout=log,stderr=subprocess.STDOUT).returncode
    (OUT/(name+'.status')).write_text(str(code)+'\n')
    print(name,code,flush=True)
    return code


def existing(part):
    return run(part,PYTHON+[HERE.parent/part/'run.py'])


def controls(folder,name):
    return run(name,['node',HERE/'d23-controls.cjs',folder,name,OUT])


def replay(folder,groups):
    for day in ('d11','d12','d14','d18','d19'):
        (OUT/'replay'/day).mkdir(parents=True,exist_ok=True)
    if 'prepare' in groups:
        assert not folder
        code=run('setup',PYTHON+[HERE/'trial.py','start','--restartable','--record',OUT/'replay/d18/trial.json'])
        assert code==0
        prefix='Private trial directory '
        folder=Path(next(s[len(prefix):] for s in (OUT/'setup.log').read_text().splitlines() if s.startswith(prefix)))
        print(folder,flush=True)
    assert folder and folder.resolve().parent==Path('/private/tmp') and folder.name.startswith('cosmo-a-')
    cfg=json.loads((folder/'trial.json').read_text())
    assert cfg['project']==json.loads((OUT/'replay/d18/trial.json').read_text())['project']
    for name in groups:
        if name=='prepare':continue
        if name in ('edit','office','search','links','map','tools','late'):
            controls(folder,name)
        elif name=='restore':
            run(name,PYTHON+[HERE/'d18-restore.py',folder])
        elif name=='purge':
            run(name,['node',HERE/'d18-erase.cjs',folder])
        elif name=='saved':
            run(name,['node',HERE/'d07-history.cjs',folder,OUT/'saved','--save-outputs'])
        elif name=='conditional':
            run(name,['node',HERE/'d23-conditional.cjs',folder,OUT])
        elif name=='approval':
            run(name,['node',HERE/'d08.cjs',folder,'primary','green',OUT/'approval'])
        elif name=='lock':
            run(name,['node',HERE/'d03-auth.cjs',folder,'after',OUT/'lock'])
        else:
            scripts={'gate':'d11-gate','intake':'d12-intake','camera':'d14-camera','backup':'d18-backup','dismiss':'d18-dismiss','settings':'d19-settings'}
            run(name,['node',HERE/(scripts[name]+'.cjs'),folder])
    failed=[s for s in groups if s!='prepare' and (OUT/(s+'.status')).read_text().strip()!='0']
    if failed:raise SystemExit('Failed D23 suites: '+', '.join(failed))
    return folder


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('groups',nargs='+')
    parser.add_argument('--folder',type=Path)
    args=parser.parse_args()
    if args.groups==['legacy'] or all(s in ('v7_part1','v7_part3') for s in args.groups):
        suites=('v7_part1','v7_part3') if args.groups==['legacy'] else args.groups
        raise SystemExit(any([existing(s) for s in suites]))
    replay(args.folder,args.groups)
