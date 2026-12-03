"""Join D01 control identities to real browser events from passing D23 suites."""
from collections import Counter, defaultdict
import json
from pathlib import Path
import re
HERE=Path(__file__).resolve().parent
OUT=HERE/'evidence/days/d23'


def build():
    sources=defaultdict(set)
    for status in OUT.glob('*.status'):
        assert status.read_text().strip()=='0',status.name
        for line in status.with_suffix('.jsonl').read_text().splitlines():
            event=json.loads(line)
            sources[event['screen'],event['i']].add(event['suite'])
    outcomes={'setup':'replay/d18/trial.json','gate':'replay/d11/after.json','intake':'replay/d12/intake.json','camera':'replay/d14/camera.json',
              'backup':'replay/d18/backup.json','purge':'replay/d18/erase.json','dismiss':'replay/d18/dismiss.json','settings':'replay/d19/settings.json',
              'approval':'approval/green.json','lock':'lock/auth.json','saved':'saved/saved-history.json','v7_part1':'v7_part1.log','v7_part3':'v7_part3.log'}
    rows=[]
    for line in (HERE.parents[1]/'D01-controls.md').read_text().splitlines():
        group=re.match(r'^### .*· `([a-z-]+)\.html` \(',line)
        if group:screen=group[1];index=0
        control=re.match(r'^\| L(\d+) \| (.*?) \| `([^`]+)` \| (.*?) \| (.*?) \|',line)
        if not control:continue
        index+=1
        suites=sorted(sources[screen,index])
        limited=screen=='index' and index in (17,18)
        rows.append(dict(screen=screen,index=index,line=int(control[1]),label=control[2],baselineSelector=control[3],
                         expectation=control[5],suites=suites,scenarioEvidence=[outcomes.get(s,s+'.json') for s in suites],
                         status='offline branch only' if limited else 'exercised in passing scenario' if suites else 'untested'))
    assert len(rows)==191 and all(r['suites'] for r in rows)
    assert all((OUT/file).is_file() for row in rows for file in row['scenarioEvidence'])
    result=dict(scope='Each row records an actual control event and a successful containing scenario. Independent business-effect assertions are at the scenario level, not counted per row.',
                denominator=len(rows),executed=sum(bool(r['suites']) for r in rows),
                verdicts=dict(Counter(r['status'] for r in rows)),rows=rows)
    (OUT/'controls.json').write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n')
    print(result['denominator'],result['executed'],result['verdicts'])


if __name__=='__main__':build()
