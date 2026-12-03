"""Start an isolated Cosmo acceptance instance or remove a previously created one."""
import argparse
import json
import os
from pathlib import Path
import re
import secrets
import socket
import subprocess
import tempfile
import time
from urllib.request import urlopen

HERE = Path(__file__).resolve().parent
PROBES = HERE.parent
BUNDLED_NODE = Path.home() / '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules'


def compose(trial, *args, capture=False):
    assert re.fullmatch(r'cosmo-a-[a-f0-9]{16}', trial['project'])
    assert 1024 < trial['port'] < 65536 and trial['port'] != 8765
    files = ['-f', str(PROBES/'v7_part1/compose.yaml'), '-f', str(PROBES/'v7_part2/compose.yaml')]
    if trial.get('restartable'):
        files += ['-f', str(HERE/'restart.compose.yaml')]
    return subprocess.run(['docker', 'compose', '-p', trial['project'], *files, *args],
                          env=dict(os.environ, TRIAL_PORT=str(trial['port']), TRIAL_DB_PASSWORD=trial['db_password']),
                          text=True, check=True, stdout=subprocess.PIPE if capture else None).stdout


def stop(folder, trial):
    compose(trial, 'down', '-v')
    for name in ('trial.json', 'session.json', 'setup-code', 'fixtures.json'):
        (folder/name).unlink(missing_ok=True)
    folder.rmdir()


def start(record, restartable=False):
    folder = Path(tempfile.mkdtemp(prefix='cosmo-a-', dir='/private/tmp'))
    with socket.socket() as sock:
        sock.bind(('127.0.0.1', 0))
        port = sock.getsockname()[1]
    trial = dict(project='cosmo-a-'+secrets.token_hex(8), port=port, origin=f'http://127.0.0.1:{port}',
                 db_password=secrets.token_urlsafe(32), password=secrets.token_urlsafe(32), restartable=restartable)
    (folder/'trial.json').write_text(json.dumps(trial))
    print('Private trial directory', folder, flush=True)
    try:
        compose(trial, 'up', '-d', '--pull', 'never')
        deadline = time.monotonic() + 60
        while time.monotonic() < deadline:
            try:
                with urlopen(trial['origin'], timeout=1) as response:
                    if response.status == 200:
                        break
            except OSError:
                time.sleep(.25)
        else:
            raise TimeoutError('Trial HTTP startup')
        for worker in (['app.bootstrap', 'worker'], ['app.semantic']):
            compose(trial, 'exec', '-d', 'product', 'python', '-m', *worker)
        (folder/'setup-code').write_text(compose(trial, 'exec', '-T', 'product', 'python', '-m', 'app.bootstrap', 'setup-code', capture=True).strip())
        env = dict(os.environ, NODE_PATH=os.environ.get('NODE_PATH', str(BUNDLED_NODE)))
        subprocess.run(['node', str(HERE/'d01.cjs'), str(folder)], check=True, env=env)
        fixtures = json.loads((folder/'fixtures.json').read_text())
        rows = compose(trial, 'exec', '-T', 'db', 'psql', '-U', 'postgres', '-At', '-c',
                       "SELECT document_id, id, sha FROM original_version WHERE name='Cosmo-A-current.txt'", capture=True).strip().split('|')
        assert rows == [fixtures['document'], fixtures['version'], fixtures['sha256']], rows
        storage = 'project volume' if restartable else 'tmpfs'
        report = dict(project=trial['project'], port=port, database='PostgreSQL / '+storage, binding='127.0.0.1', **fixtures,
                      database_matches_browser=True)
        if record:
            record.parent.mkdir(parents=True, exist_ok=True)
            record.write_text(json.dumps(report, ensure_ascii=False, indent=2)+'\n')
        print(json.dumps(report, ensure_ascii=False), flush=True)
    except BaseException:
        stop(folder, trial)
        raise
    finally:
        (folder/'setup-code').unlink(missing_ok=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action', choices=('start', 'stop', 'restart'))
    parser.add_argument('folder', nargs='?', type=Path)
    parser.add_argument('--record', type=Path, help='Write the synthetic browser/DB baseline to a specified file')
    parser.add_argument('--restartable', action='store_true', help='Use disposable project volumes for a restart acceptance test')
    args = parser.parse_args()
    os.umask(0o077)
    if args.action == 'start' and args.folder is None:
        start(args.record, args.restartable)
    elif args.action in ('stop','restart') and args.folder:
        folder = args.folder.resolve(strict=True)
        assert folder.parent == Path('/private/tmp') and folder.name.startswith('cosmo-a-') and folder.stat().st_uid == os.getuid()
        cfg=json.loads((folder/'trial.json').read_text())
        if args.action=='stop':
            stop(folder,cfg)
        else:
            assert cfg['restartable']
            compose(cfg,'restart','product')
            for worker in (['app.bootstrap','worker'],['app.semantic']):
                compose(cfg,'exec','-d','product','python','-m',*worker)
    else:
        parser.error('Use start or stop <private trial directory>')
