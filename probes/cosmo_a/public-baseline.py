"""Compare public static bytes and preserved local records without opening an owner session."""
from datetime import datetime
import hashlib
import json
from pathlib import Path
import subprocess
import sys
from urllib.error import HTTPError
from urllib.request import urlopen

ROOT=Path(__file__).resolve().parents[2]
BASE='http://127.0.0.1:8765'
def git(*args):
    return subprocess.check_output(['git',*args],cwd=ROOT)
def sha(data):
    return hashlib.sha256(data).hexdigest()
def run(output):
    prefix=git('rev-parse','--show-prefix').decode().strip()
    head=git('rev-parse','HEAD').decode().strip()
    release='5d0f2e1c824115dbb38d98971a759705e9e4f1e4'
    rows=[]
    for file in git('ls-tree','-r','--name-only',release,'--','app/static').decode().splitlines():
        with urlopen(BASE+'/'+file.removeprefix('app/'),timeout=5) as reply:
            content=reply.read()
        release_sha=sha(git('show',release+':'+prefix+file))
        head_sha=sha(git('show',head+':'+prefix+file))
        rows.append(dict(file=file,delivered=sha(content),deployedSource=release_sha,head=head_sha))
    try:
        with urlopen(BASE+'/static/result-meta.mjs',timeout=5) as reply: new_asset=reply.status
    except HTTPError as e: new_asset=e.code
    original={'RESULTS.md':'3023210f6c54e0bdc25f226e4a2f0e1a342111a93224175367c2dd79c0ffc5c2',
              'LIVE_46_51.jsonl':'31e6680ebece352b5824d6ba6bbb34017094b96e570502793ae63f6f27c90ae8'}
    preserved={file:sha((ROOT/'probes/v7_day45'/file).read_bytes()) for file in original}
    images={service:subprocess.check_output(['docker','inspect','--format','{{.Image}}','gyeol-local-'+service+'-1'],text=True).strip()
            for service in ['web-api','db']}
    result=dict(time=datetime.now().astimezone().isoformat(timespec='seconds'), origin=BASE,reference=release,head=head,
                releasedMatched=sum(r['delivered']==r['deployedSource'] for r in rows),headMatched=sum(r['delivered']==r['head'] for r in rows),
                addedModuleStatus=new_asset,assets=rows,existingRecords=preserved,images=images)
    assert result['releasedMatched']==len(rows)==53 and result['headMatched']==32 and new_asset==404
    assert preserved==original and images=={'web-api':'sha256:b55c54ec0af2881d440306e6429f394156c979c278fecf52b85c5b62918355ad',
                                            'db':'sha256:484e838076e04939d27d3e176e91c86eea96236126023be8d3059761122e579f'}
    output.write_text(json.dumps(result,indent=2)+'\n')
    print('PASS 53/53 public assets, web/db image IDs and both original local record hashes match D01')
if __name__=='__main__': run(Path(sys.argv[1]) if len(sys.argv)>1 else ROOT/'probes/cosmo_a/evidence/public-baseline.json')
