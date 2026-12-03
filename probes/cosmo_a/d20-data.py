"""Execute inside the selected historical or current product container, using only synthetic records."""
import hashlib
import io
import json
from pathlib import Path
import secrets
import sys
from uuid import uuid4

from psycopg.types.json import Jsonb
from app import db, web
from app.bootstrap import issue_code
from app.originals import Originals
from app.recovery import backup,restore

shared=Path('/transfer')
ledger=Path('/tmp/d20-ledger')
ledger.write_text('[]')


def seed():
    db.initialize()
    docs=[uuid4(),uuid4()]
    versions=[uuid4(),uuid4()]
    item,proposal=uuid4(),uuid4()
    store=Originals('/state/originals')
    with db.connect() as c:
        assert c.execute('SELECT count(*) FROM original_version').fetchone()==(0,)
        for index,(doc,version) in enumerate(zip(docs,versions)):
            body=('RoundTripCosmo '+str(index)).encode()
            sha=hashlib.sha256(body).hexdigest()
            store.publish(io.BytesIO(body),len(body),sha)
            c.execute('INSERT INTO document VALUES (%s)',(doc,))
            c.execute('INSERT INTO original_version(id,document_id,sha,name,size) VALUES (%s,%s,%s,%s,%s)',(version,doc,sha,'복구-'+str(index)+'.txt',len(body)))
            c.execute("INSERT INTO original_check(sha,state) VALUES (%s,'ready')",(sha,))
            c.execute('INSERT INTO extract_job(id,version,status,generation) VALUES (%s,%s,%s,3)',(uuid4(),version,'failed' if index else 'ready'))
        a,b=versions
        blocks=[dict(anchor={'page':1},text='첫 단락'),dict(anchor={'page':2},text='RoundTripCosmo 원문 근거')]
        c.execute('INSERT INTO extraction VALUES (%s,3,%s)',(a,Jsonb(dict(status='ready',format='txt',blocks=blocks))))
        c.execute("INSERT INTO search_passage(source,generation,block,kind,body,anchor) VALUES (%s,3,2,'body',%s,%s) ON CONFLICT DO NOTHING",(a,blocks[1]['text'],Jsonb({'page':2})))
        fields={'title':'사용자 수정 제목','classification':['실습 분류'],'summary':'저장한 요약'}
        c.execute('INSERT INTO annotations VALUES (%s,2,%s)',(a,Jsonb(fields)))
        c.execute('INSERT INTO edit_history(version,revision,before_value,after_value) VALUES (%s,2,%s,%s)',(a,Jsonb({'title':'이전 제목'}),Jsonb(fields)))
        c.execute("INSERT INTO map_edge VALUES(%s,%s,'reference',%s,%s,3,2,'원문 인용','명시 참조','D20')",(*docs,a,b))
        f=dict(title='소유자 확정 항목',date='2026-12-04',domain='과제',kind='task',checks=[],start=None,end=None,done=False)
        facts=dict(reason='합성 근거',dates=[dict(raw='12월 4일',block=2,date='2026-12-04')])
        c.execute('INSERT INTO planner_source VALUES(%s,true,3)',(a,))
        c.execute("INSERT INTO proposal(id,version,generation,fingerprint,origin,facts,draft,state) VALUES(%s,%s,3,'roundtrip','local',%s,%s,'approved')",(proposal,a,Jsonb(facts),Jsonb(f)))
        c.execute('INSERT INTO planner_item(id,proposal,fields) VALUES(%s,%s,%s)',(item,proposal,Jsonb(f)))
        c.execute('INSERT INTO planner_approval(proposal,item,revision,confirmed) VALUES(%s,%s,1,%s)',(proposal,item,Jsonb(f)))
        ref=dict(version=str(a),generation=3,block=2,quote=blocks[1]['text'])
        c.execute("INSERT INTO ai_record(id,purpose,question,model,policy_revision,sources,answer,cache_key) VALUES(%s,'ask','합성 질문','local',1,%s,%s,'D20')",(uuid4(),Jsonb([ref]),Jsonb({'parts':[{'status':'answered','text':'저장한 답변','citations':[ref]}]})))
    return dict(versions=list(map(str,versions)),item=str(item),proposal=str(proposal))


def observation(ids):
    web.HOST='127.0.0.1:18769'
    origin='http://'+web.HOST
    client=web.create_app().test_client()
    secret=secrets.token_urlsafe(24)
    for route,body in [('/setup',{'code':issue_code(),'password':secret}),('/login',{'password':secret})]:
        assert client.post(route,base_url=origin,headers={'Origin':origin},json=body).status_code==200
    def get(route):
        res=client.get(route,base_url=origin)
        assert res.status_code==200,(route,res.status_code)
        return res
    originals={v:hashlib.sha256(get('/api/v1/originals/'+v).data).hexdigest() for v in ids['versions']}
    results=get('/api/v1/search?q=RoundTripCosmo').json['results']
    assert results
    with db.connect() as c:
        tables=['annotations','edit_history','map_edge','planner_item','planner_approval','ai_record','extract_job']
        hashes={t:hashlib.sha256(json.dumps(c.execute('SELECT row_to_json(t)::text FROM '+t+' t ORDER BY row_to_json(t)::text').fetchall()).encode()).hexdigest() for t in tables}
        failed=c.execute("SELECT version::text,generation FROM extract_job WHERE status='failed'").fetchall()
        assert len(failed)==1
    evidence=get('/api/v1/extractions/'+ids['versions'][0]+'/3').json['blocks'][1]
    assert evidence['anchor']['page']==2
    return dict(originals=originals,tables=hashes,failed=failed,citation=evidence,search=[(r['source'],r.get('generation'),r.get('block')) for r in results])


if sys.argv[1]=='make':
    ids=seed()
    before=observation(ids)
    snapshot=backup()
    import shutil
    shutil.copytree(snapshot,shared/'snapshot')
    (shared/'old.json').write_text(json.dumps(dict(ids=ids,before=before),ensure_ascii=False))
else:
    restore(shared/'snapshot',ledger)
    old=json.loads((shared/'old.json').read_text())
    after=json.loads(json.dumps(observation(old['ids'])))
    assert after==old['before'],(after,old['before'])
    print(json.dumps(dict(**old,after=after),ensure_ascii=False))
