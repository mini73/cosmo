const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {randomUUID} = require('node:crypto');
const {execFileSync} = require('node:child_process');
const {openTrial} = require('./browser.cjs');

const [folder, label, mode = 'green', output] = process.argv.slice(2);
assert.ok(['primary','secondary'].includes(label) && ['red','green','revision'].includes(mode));
const project = JSON.parse(fs.readFileSync(path.join(folder,'trial.json'))).project;
assert.match(project,/^cosmo-a-[0-9a-f]{16}$/);
const directory = output || path.join(__dirname,'evidence','d08',label);
const wait = ms => new Promise(resolve=>setTimeout(resolve,ms));
async function until(fn,label) {
  const deadline=Date.now()+45000;
  while(Date.now()<deadline) { const value=await fn(); if(value)return value; await wait(150); }
  throw Error('Timeout: '+label);
}
function counts(proposal){
  assert.match(proposal,/^[0-9a-f-]{36}$/);
  const sql="SELECT json_build_object('items',(SELECT count(*) FROM planner_item WHERE proposal='"+proposal+"'),'approvals',(SELECT count(*) FROM planner_approval WHERE proposal='"+proposal+"'),'keys',(SELECT count(*) FROM planner_action a JOIN planner_item i ON a.item=i.id WHERE i.proposal='"+proposal+"'),'ids',(SELECT coalesce(json_agg(id),'[]') FROM planner_item WHERE proposal='"+proposal+"'),'title',(SELECT fields->>'title' FROM planner_item WHERE proposal='"+proposal+"'))";
  return JSON.parse(execFileSync('docker',['exec',project+'-db-1','psql','-XAt','-U','postgres','-v','ON_ERROR_STOP=1','-c',sql],{encoding:'utf8'}));
}
async function run() {
  fs.mkdirSync(directory,{recursive:true});
  const {page,context,browser,origin,fixtures,external}=await openTrial(folder,{viewport:{width:label==='primary'?1440:390,height:label==='primary'?980:844}});
  try{
    const get=async p=>{const r=await context.request.get(origin+p);assert.equal(r.status(),200,p);return r.json();};
    const planner=()=>get('/api/v1/planner');
    const status=await get('/api/v1/status');
    const post=async(p,body)=>{
      const r=await context.request.post(origin+p,{headers:{'Origin':origin,'X-CSRF-Token':status.csrf},data:body});
      return {status:r.status(),data:await r.json().catch(()=>({}))};
    };
    if(mode==='revision'){
      const result=JSON.parse(fs.readFileSync(path.join(directory,'green.json')));assert.equal(result.project,project);
      const original=result.traces.find(t=>t.step==='upload, extracted and discovered approval');
      const revision=result.traces.find(t=>t.step.startsWith('captured revision')).currentRev;
      const item=result.traces.find(t=>t.step.startsWith('first 201')).item;
      const saved=(await planner()).items.find(i=>i.id===item&&i.proposal===original.proposal);assert.ok(saved);
      const url='/api/v1/planner/proposals/'+original.proposal+'/approve';
      const before=counts(original.proposal);
      const replay=await post(url,{key:randomUUID(),fields:saved.fields,revision:revision+1});
      const after=counts(original.proposal);
      assert.deepEqual(after.ids,[item]);assert.equal(after.approvals,1);assert.equal(after.title,saved.fields.title);
      const data={project,proposal:original.proposal,item,approvedRevision:revision,submittedRevision:revision+1,
        request:'fresh key with unchanged approved fields and mismatched original revision',expectedStatus:409,replay,before,after};
      fs.writeFileSync(path.join(directory,'revision-'+(replay.status===409?'green':'red')+'.json'),JSON.stringify(data,null,2)+'\n');
      assert.equal(replay.status,409);assert.equal(replay.data.reason,'stale_proposal');assert.equal(replay.data.item,item);
      assert.equal(after.keys,before.keys);console.log('GREEN original revision',label,item);return;
    }
    const mark=randomUUID().slice(0,8);
    const report={project,mode,viewport:page.viewportSize(),tag:mark,traces:[]};
    const save=()=>fs.writeFileSync(path.join(directory,mode+'.json'),JSON.stringify(report,null,2)+'\n');
    const shot=name=>page.screenshot({path:path.join(directory,name+'.png')});
    const trace=(step,data)=>{report.traces.push({step,...data});save();};
    const today=(await planner()).today;
    const seed=async suffix=>{
      await page.goto(origin); await page.locator('#collection').waitFor();
      await page.locator('#planner-permit').check();
      const name='D08-'+mark+'-'+suffix+'.txt';
      const upload=page.waitForResponse(r=>r.url().includes('/files/')&&r.request().method()==='POST');
      await page.locator('#files').setInputFiles({name,mimeType:'text/plain',buffer:Buffer.from('D08 '+mark+' '+suffix+' 과제\n제출 마감 '+today)});
      const response=await upload;assert.ok(response.ok());
      const {version}=await response.json();await page.locator('#collected a').filter({hasText:name}).waitFor();
      const p=await until(async()=>(await planner()).proposals.find(p=>p.version===version),'new extracted proposal');
      assert.ok(!Object.values(fixtures.proposals).includes(p.id)); assert.equal(p.state,'discovered');
      const before=counts(p.id);assert.equal(before.items,0);assert.equal(before.approvals,0);
      trace('upload, extracted and discovered '+suffix,{version,proposal:p.id,revision:p.revision,source:name,before});return p;
    };
    const endpoint=p=>'/api/v1/planner/proposals/'+p.id+'/approve';
    const p=await seed('approval');
    if(mode==='red'){
      const first={key:randomUUID(),revision:p.revision,fields:{...p.draft,title:'D08 '+mark+' 원 승인',date:today}};
      const approved=await post(endpoint(p),first);assert.equal(approved.status,201);
      const altered=await post(endpoint(p),{...first,key:randomUUID(),fields:{...first.fields,title:'D08 '+mark+' 변경된 제목',date:'2040-04-04'}});
      trace('different key and different title/date after approval',{expectedStatus:409,first:approved,altered,db:counts(p.id)});
      assert.equal(altered.status,200);assert.equal(altered.data.item,approved.data.item);
      console.log('RED',label,'changed fields returned 200',approved.data.item);return;
    }
    await verify({page,origin,get,planner,post,p,today,mark,trace,shot,seed,endpoint,external,report});
    report.passed=true;save();console.log('GREEN',label,project);
  }finally{await browser.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1;});

async function verify({page,origin,get,planner,post,p,today,mark,trace,shot,seed,endpoint,external}) {
  const url=endpoint(p), editor=page.locator('#editor');
  const beforeHome=(await get('/api/v1/home/overview')).cards.today;
  const beforeCalendar=(await planner()).items.filter(i=>i.fields.date===today);
  const occupied=beforeCalendar.filter(i=>i.fields.start).map(i=>[i.fields.start,i.fields.end]);
  let start,end;
  for(let h=0;h<24;h++)for(let m=0;m<60;m+=15){
    const prefix=String(h).padStart(2,'0')+':', s=prefix+String(m).padStart(2,'0'), e=prefix+String(m+9).padStart(2,'0');
    if(!start && !occupied.some(([a,b])=>s<b&&e>a)){start=s;end=e;}
  }
  assert.ok(start,'available 9-minute isolated slot today');
  function fields(title){return {title,date:today,domain:'과제',kind:'event',start,end,done:false,checks:[]};}
  async function review(proposal,title){
    await page.goto(origin+'/static/brief.html?view=pending&source='+proposal.version);
    await page.locator('#proposals [data-review="'+proposal.id+'"]').click();await editor.locator('form').waitFor();
    await editor.getByText('제안 내용 편집',{exact:true}).click();
    await editor.getByLabel('제목',{exact:true}).fill(title);
    await editor.getByLabel('확정 날짜',{exact:true}).fill(today);
    await editor.locator('label').filter({hasText:/^유형/}).locator('select').selectOption('event');
    await editor.getByLabel('시작',{exact:true}).fill(start);await editor.getByLabel('종료',{exact:true}).fill(end);
    return editor.locator('button[type=submit]');
  }
  const originalRev=p.revision, title='D08 '+mark+' 승인 연타';
  const hold=await post(url.replace(/approve$/,'hold'),{revision:originalRev});assert.equal(hold.status,200);
  const revisit=await post(url.replace(/approve$/,'revisit'),{revision:originalRev+1});assert.equal(revisit.status,200);
  const stale=await post(url,{revision:originalRev,key:randomUUID(),fields:fields(title)});
  assert.equal(stale.status,409);assert.equal(stale.data.reason,'stale_proposal');assert.equal(counts(p.id).items,0);
  const current=(await planner()).proposals.find(x=>x.id===p.id);assert.equal(current.revision,originalRev+2);
  trace('captured revision superseded by hold + revisit',{originalRev,currentRev:current.revision,stale});
  const submit=await review(current,title);
  const calls=[];
  let signal,release;
  const received=new Promise(resolve=>signal=resolve), gate=new Promise(resolve=>release=resolve);
  await page.route('**'+url,async r=>{
    calls.push(r.request().postDataJSON());
    if(calls.length===1) return r.fulfill({status:503,json:{error:'D08 합성 오류 · 저장 전'}});
    signal();await gate;await r.continue();
  });
  await submit.click();
  await until(async()=>calls.length===1 && await submit.isEnabled() && (await editor.innerText()).includes('다시 시도'),'failed approval retry prompt');
  const failedMessage=await editor.locator('[role=alert]').innerText();
  assert.equal(counts(p.id).items,0);assert.equal(await editor.getByLabel('제목',{exact:true}).inputValue(),title);
  trace('503 before commit then actual planner read',{message:failedMessage,key:calls[0].key,db:counts(p.id)});
  await shot('failure-before-commit');
  await submit.scrollIntoViewIfNeeded();const box=await submit.boundingBox();assert.ok(box);
  const actual=page.waitForResponse(r=>r.url()===origin+url && r.request().method()==='POST');
  await page.mouse.click(box.x+box.width/2,box.y+box.height/2,{clickCount:3});
  await received;await wait(250);
  try{
    const pendingDb=counts(p.id);assert.equal(calls.length,2);assert.equal(await submit.isDisabled(),true);assert.equal(pendingDb.items,0);
    assert.equal(calls[0].key,calls[1].key);assert.deepEqual(calls[0],calls[1]);
    assert.equal(await editor.getAttribute('aria-busy'),'true');
    assert.ok((await editor.locator('[role=status]').innerText()).includes('처리'));
    assert.equal(await editor.getByRole('button',{name:'닫기',exact:true}).isDisabled(),true);
    await page.keyboard.press('Escape');assert.equal(await editor.isVisible(),true);
    trace('three actual mouse clicks while request held',{mouseClickCount:3,approvalPOSTs:1,key:calls[1].key,disabled:true,db:pendingDb});
    await shot('processing-triple-click');
  }finally{release();}
  const response=await actual;assert.equal(response.status(),201);const {item}=await response.json();
  await editor.waitFor({state:'hidden'}); await page.unroute('**'+url);
  assert.equal(calls.length,2);const one=counts(p.id);assert.deepEqual(one.ids,[item]);assert.equal(one.approvals,1);assert.equal(one.keys,1);
  const body=calls[1];
  async function checkSurfaces(refresh){
    const cal='/static/calendar.html?day='+today,home='/static/home.html';
    if(refresh){await page.goto(origin+cal);await page.reload();}else await page.goto(origin+cal);
    const row=page.locator('#items .entry[data-item="'+item+'"]');await row.waitFor();assert.equal(await row.count(),1);
    assert.ok((await row.innerText()).includes(title));
    assert.equal(await page.locator('#items .entry').count(),beforeCalendar.length+1);
    await shot(refresh?'calendar-reload':'calendar');
    if(refresh){await page.goto(origin+home);await page.reload();}else await page.goto(origin+home);
    const homeRow=page.locator('#today li[data-item="'+item+'"]');await homeRow.waitFor();assert.equal(await homeRow.count(),1);
    assert.ok((await homeRow.innerText()).includes(title));assert.equal(await page.locator('#today li[data-item]').count(),beforeHome.length+1);
    await shot(refresh?'home-reload':'home');
    const apiCalendar=(await planner()).items.filter(i=>i.fields.date===today);
    const apiHome=(await get('/api/v1/home/overview')).cards.today;
    assert.equal(apiCalendar.filter(i=>i.id===item).length,1);assert.equal(apiHome.filter(i=>i.id===item).length,1);
    trace(refresh?'calendar + home reloaded':'first 201, calendar + home',{item,status:201,db:counts(p.id),date:today,title,
      calendarCount:[beforeCalendar.length,apiCalendar.length],homeCount:[beforeHome.length,apiHome.length],domRowsBySameID:{calendar:1,home:1}});
  }
  await checkSurfaces(false);
  const [sameA,sameB,otherKey]=await Promise.all([post(url,body),post(url,body),post(url,{...body,key:randomUUID()})]);
  for(const r of [sameA,sameB,otherKey]){assert.equal(r.status,200);assert.equal(r.data.item,item);}
  const changed={...body,fields:{...body.fields,title:title+' 변경',date:'2040-04-04'}};
  const changedSame=await post(url,changed),changedOther=await post(url,{...changed,key:randomUUID()});
  assert.equal(changedSame.status,409);assert.equal(changedOther.status,409);assert.equal(changedOther.data.reason,'already_approved');
  const wrongRevision=await post(url,{...body,key:randomUUID(),revision:body.revision+1});
  assert.equal(wrongRevision.status,409);assert.equal(wrongRevision.data.reason,'stale_proposal');assert.equal(wrongRevision.data.item,item);
  const dedup=counts(p.id);assert.equal(dedup.keys,2);assert.equal(dedup.approvals,1);assert.deepEqual(dedup.ids,[item]);assert.equal(dedup.title,title);
  trace('concurrent replay and body conflicts',{sameKey:[sameA,sameB],sameFieldsNewKey:otherKey,changedSameKey:changedSame,changedNewKey:changedOther,unchangedFieldsNewKeyWrongRevision:wrongRevision,db:dedup});
  await checkSurfaces(true);
  const second=await seed('overlap'), otherUrl=endpoint(second), otherTitle='D08 '+mark+' 겹침 확인';
  const confirm=await review(second,otherTitle);
  const overlapsResponse=page.waitForResponse(r=>r.url()===origin+otherUrl);
  await confirm.click();const r=await overlapsResponse;assert.equal(r.status(),409);
  const overlap=await r.json();assert.match(overlap.confirmation,/^[0-9a-f]{64}$/);
  assert.ok(overlap.overlaps.some(x=>x.id===item&&x.title===title));
  const firstTry=r.request().postDataJSON();assert.ok(!firstTry.overlap_confirmation);
  await editor.getByRole('button',{name:'겹쳐도 추가'}).waitFor();
  assert.ok((await editor.locator('[role=alert]').innerText()).includes(title));assert.equal(counts(second.id).items,0);
  const falseToken=await post(otherUrl,{...firstTry,overlap_confirmation:'invalid'});
  assert.equal(falseToken.status,409);assert.equal(falseToken.data.confirmation,overlap.confirmation);assert.equal(counts(second.id).approvals,0);
  trace('overlap requires explicit confirmation',{status:409,conflictingIDs:overlap.overlaps.map(x=>x.id),token:overlap.confirmation,wrongTokenRejected:falseToken.status,db:counts(second.id)});
  await shot('overlap-before-confirmation');
  let committed,approvedBody,blockRead=false,failedReads=0;
  await page.route('**/api/v1/planner',route=>{
    if(blockRead){failedReads++;return route.fulfill({status:503,json:{error:'D08 확인 일시 실패'}});}
    return route.continue();
  });
  await page.route('**'+otherUrl,async route=>{
    approvedBody=route.request().postDataJSON();const committedResponse=await route.fetch();committed={status:committedResponse.status(),data:await committedResponse.json()};
    blockRead=true;await route.abort('failed');
  });
  await editor.getByRole('button',{name:'겹쳐도 추가'}).click();
  const verify=editor.getByRole('button',{name:'승인 결과 다시 확인'});await verify.waitFor();
  assert.ok(failedReads>0);assert.equal(committed.status,201);assert.equal(approvedBody.key,firstTry.key);assert.equal(approvedBody.overlap_confirmation,overlap.confirmation);
  const lost=counts(second.id);assert.deepEqual(lost.ids,[committed.data.item]);assert.equal(lost.approvals,1);
  assert.ok(await confirm.isDisabled());await shot('response-lost');
  blockRead=false; await verify.click();await editor.waitFor({state:'hidden'});
  const recovered=(await planner()).items.filter(i=>i.proposal===second.id);assert.deepEqual(recovered.map(i=>i.id),lost.ids);
  const replay=await post(otherUrl,approvedBody);assert.equal(replay.status,200);assert.equal(replay.data.item,lost.ids[0]);
  trace('real 201 committed, reply lost; GET initially unavailable then verified',{approval:committed,transport:'ERR_FAILED',initialRead503:failedReads,
    verifiedItem:recovered[0].id,confirmationToken:approvedBody.overlap_confirmation,replay,db:counts(second.id)});
  assert.deepEqual(external,[]);
}
