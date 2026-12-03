const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {execFileSync}=require('node:child_process');
const {openTrial}=require('./browser.cjs');

// Start a fresh D01 trial for each execution. Its reserved current proposal must still be pending.
const [folder,label,output]=process.argv.slice(2);
assert.ok(['primary','secondary'].includes(label));
const project=JSON.parse(fs.readFileSync(path.join(folder,'trial.json'))).project;
assert.match(project,/^cosmo-a-[a-f0-9]{16}$/);
const dir=output || path.join(__dirname,'evidence/d09',label);
const write=(name,data)=>fs.writeFileSync(path.join(dir,name),JSON.stringify(data,null,2)+'\n');
const sql=q=>execFileSync('docker',['exec',project+'-db-1','psql','-XAt','-U','postgres','-v','ON_ERROR_STOP=1','-c',q],{encoding:'utf8'}).trim();
const shot=(page,name)=>page.screenshot({path:path.join(dir,name+'.png')});
async function keyboardTo(page,target){
  await target.waitFor();
  for(let i=0;i<125;i++){
    if(await target.evaluate(e=>e===document.activeElement))return i;
    await page.keyboard.press('Tab');
  }
  throw Error('Keyboard cannot reach '+await target.textContent());
}
async function enter(page,locator){await keyboardTo(page,locator);await page.keyboard.press('Enter');}
function hold(){let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};}
async function main(){
  fs.mkdirSync(dir,{recursive:true});
  const reduced=label==='secondary';
  const t=await openTrial(folder,{viewport:{width:reduced?390:1440,height:reduced?844:980},reducedMotion:reduced?'reduce':'no-preference'});
  try{await verify(t,reduced);}finally{await t.browser.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});

async function verify({page,context,origin,fixtures,browser,external},reduced){
  const {query,version,document:documentID,generation}=fixtures,id=fixtures.proposals[version];
  for(const n of [id,version,documentID])assert.match(n,/^[0-9a-f-]{36}$/);
  const txn=()=>JSON.parse(sql("SELECT json_build_object('items', (SELECT count(*) FROM planner_item WHERE proposal='"+id+"'),'ids',(SELECT coalesce(json_agg(id),'[]') FROM planner_item WHERE proposal='"+id+"'),'approvals',(SELECT count(*) FROM planner_approval WHERE proposal='"+id+"'),'state',(SELECT state FROM proposal WHERE id='"+id+"'),'dispatches',(SELECT coalesce(sum(dispatches),0) FROM ai_run))"));
  const before=txn();assert.equal(before.state,'discovered','Requires a fresh trial with unapproved D01 current proposal');assert.equal(before.items,0);assert.equal(before.dispatches,0);
  const get=async p=>{const r=await context.request.get(origin+p);assert.equal(r.status(),200,p);return r.json();};
  const planner=await get('/api/v1/planner'), proposal=planner.proposals.find(p=>p.id===id);
  assert.equal(proposal.version,version);assert.equal(proposal.generation,generation);
  const sourceDate=proposal.facts.dates.find(x=>x.month&&!x.date);assert.ok(sourceDate&&proposal.needs_confirmed_date);
  const year=planner.today.slice(0,4);
  const confirmedDate=[year,String(sourceDate.month).padStart(2,'0'),String(sourceDate.day).padStart(2,'0')].join('-');
  const title='관측 실습 과제 · D09 '+label;
  const report={project,viewport:page.viewportSize(),reduced,chrome:browser.version(),query,version,generation,document:documentID,proposal:id,before,steps:[]};
  const events=[];
  function log(step,data={}){report.steps.push({step,...data});write('flow.json',report);write('network.json',events);}
  const record=(kind,r,extra={})=>{const u=new URL(r.url());if(u.origin===origin&&u.pathname.startsWith('/api/v1/'))events.push({sequence:events.length+1,kind,method:r.method(),path:u.pathname+u.search,...extra});};
  context.on('request',r=>record('request',r));
  context.on('response',r=>record('response',r.request(),{status:r.status()}));
  context.on('requestfailed',r=>record('failed',r,{error:r.failure()?.errorText}));
  const browserPosts=()=>events.filter(e=>e.kind==='request'&&e.method==='POST');
  await page.goto(origin+'/static/search.html');await page.locator('#q').waitFor();
  assert.equal(await page.evaluate(()=>matchMedia('(prefers-reduced-motion: reduce)').matches),reduced);
  await shot(page,'search-default');
  const searchPattern='**/api/v1/search?*', pending=hold(),arrived=hold();let attempts=0;
  await page.route(searchPattern,async route=>{
    if(new URL(route.request().url()).searchParams.get('q')!==query)return route.continue();
    if(++attempts===1){arrived.resolve();await pending.promise;return route.fulfill({status:503,json:{error:'D09 합성 검색 실패'}});}
    return route.continue();
  });
  await keyboardTo(page,page.locator('#q'));await page.keyboard.insertText(query);await page.keyboard.press('Enter');await arrived.promise;
  try{await page.locator('.search-layout[data-state=pending]').waitFor();await shot(page,'search-processing');}finally{pending.resolve();}
  const retrySearch=page.locator('#retry-search');await retrySearch.waitFor();await shot(page,'search-failed');
  const answer=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/v1/search'&&r.status()===200&&new URL(r.url()).searchParams.get('q')===query);
  await enter(page,retrySearch);const row=(await (await answer).json()).results.find(x=>x.source===version);
  assert.equal(row.document,documentID);assert.equal(row.generation,generation);assert.equal(row.block,fixtures.block);
  const hit=page.locator('#exact button').filter({hasText:row.title}).first();await enter(page,hit);
  const key=await hit.getAttribute('data-key');assert.deepEqual(JSON.parse(key),['exact','file',version,generation,row.block]);
  await page.locator('#preview-proposals a').waitFor();await shot(page,'search-success');
  log('검색 요청 지연·503·재시도 200, 동일 DB 자료 선택',{key,query,sourceTitle:row.title});
  const extraction='/api/v1/extractions/'+version+'/'+generation;
  const extractionPending=hold(),extractionArrived=hold();let extractionReads=0;
  await page.route('**'+extraction,async r=>{
    if(++extractionReads===1){extractionArrived.resolve();await extractionPending.promise;return r.fulfill({status:503,json:{error:'D09 합성 원문 읽기 실패'}});}
    return r.continue();
  });
  await enter(page,page.locator('#open'));await extractionArrived.promise;
  try{await page.locator('#limits').filter({hasText:'불러오는 중'}).waitFor();await shot(page,'evidence-processing');}finally{extractionPending.resolve();}
  const retryEvidence=page.locator('#retry-source');await retryEvidence.waitFor();await shot(page,'evidence-failed');
  await enter(page,retryEvidence);const selected=page.locator('#block-'+row.block+'[aria-current=location]');await selected.waitFor();
  assert.equal(new URL(page.url()).searchParams.get('version'),version);assert.ok((await selected.innerText()).includes(query));
  await shot(page,'evidence-success');const evidenceURL=new URL(page.url());
  await enter(page,page.locator('#back-search'));await page.waitForFunction(k=>document.activeElement?.dataset.key===k,key);
  assert.equal(await hit.getAttribute('aria-pressed'),'true');assert.equal(await page.locator('#q').inputValue(),query);
  await shot(page,'search-returned-focus');
  log('원문 실패·재조회 및 검색 복귀',{url:evidenceURL.pathname+evidenceURL.search+evidenceURL.hash,restoredFocusKey:key,query:await page.locator('#q').inputValue()});
  if(reduced)await page.keyboard.press('Enter');
  const lens=page.locator('#preview-proposals a');const lensHref=await lens.getAttribute('href');assert.ok(lensHref.includes(version));
  await enter(page,lens);const card=page.locator('#proposals .entry[data-proposal="'+id+'"]');await card.waitFor();
  assert.ok((await card.innerText()).includes(proposal.draft.title));await shot(page,'lens-default');
  await enter(page,card.locator('[data-review]'));
  const edit=page.locator('#editor'),yearInput=edit.locator('input[type=number]'),date=edit.getByLabel('확정 날짜',{exact:true});
  const submit=edit.locator('[type=submit]');assert.equal(await date.inputValue(),'');assert.equal(await submit.isDisabled(),true);
  await shot(page,'review-year-required');
  await keyboardTo(page,yearInput);await page.keyboard.type(year);assert.equal(await date.inputValue(),confirmedDate);assert.ok(await submit.isEnabled());
  await enter(page,edit.getByText('제안 내용 편집',{exact:true}));
  const input=edit.getByLabel('제목',{exact:true});await keyboardTo(page,input);await input.fill(title);
  await edit.locator('label').filter({hasText:/^유형/}).locator('select').selectOption('deadline');
  const ref=proposal.references.find(r=>r.block===sourceDate.block);assert.ok(ref);
  const citation=edit.locator('a[href$="#block-'+ref.block+'"]').first();const newTab=context.waitForEvent('page');
  await enter(page,citation);const source=await newTab;
  const citeBlock=source.locator('#block-'+ref.block+'[aria-current=location][data-lens-evidence]');await citeBlock.waitFor();
  assert.ok((await citeBlock.innerText()).includes(ref.quote));const citeURL=new URL(source.url());
  assert.equal(citeURL.searchParams.get('version'),version);assert.equal(citeURL.searchParams.get('generation'),String(generation));
  await shot(source,'evidence-lens-citation');const closed=source.waitForEvent('close');await keyboardTo(source,source.locator('#back-search'));
  await source.keyboard.press('Enter').catch(e=>{if(!source.isClosed())throw e;});await closed;
  await page.bringToFront();await page.waitForFunction(h=>document.activeElement?.href===h,citeURL.href);
  assert.equal(await input.inputValue(),title);assert.equal(await date.inputValue(),confirmedDate);assert.equal(await yearInput.inputValue(),year);
  assert.equal(await card.count(),1);
  assert.ok((await edit.locator('h2').innerText()).includes(proposal.draft.title));
  await shot(page,'lens-returned-draft');
  log('Lens 원문 인용과 같은 제안 초안 복귀',{scopedHref:lensHref,rawDate:sourceDate.raw,sourceBlock:ref.block,quote:ref.quote,
    citation:citeURL.pathname+citeURL.search+citeURL.hash,title,confirmedDate,restoredFocus:'citation link',beforeApproval:txn()});
  const pathApprove='/api/v1/planner/proposals/'+id+'/approve',approveRequests=[],slow=hold(),sent=hold();
  await page.route('**'+pathApprove,async r=>{
    approveRequests.push(r.request().postDataJSON());
    if(approveRequests.length===1)return r.abort('failed');
    if(approveRequests.length===2){sent.resolve();await slow.promise;}
    return r.continue();
  });
  await enter(page,submit);
  await edit.locator('[role=alert]').filter({hasText:'아직 승인되지 않았습니다'}).waitFor();
  assert.equal(txn().items,0);await shot(page,'lens-failed');
  const success=page.waitForResponse(r=>r.url()===origin+pathApprove&&r.status()===201);
  await enter(page,submit);await sent.promise;
  try{assert.equal(await edit.getAttribute('aria-busy'),'true');assert.equal(await submit.isDisabled(),true);
    assert.equal(txn().items,0);await shot(page,'lens-processing');}
  finally{slow.resolve();}
  const response=await success;const {item}=await response.json();await edit.waitFor({state:'hidden'});
  assert.equal(approveRequests.length,2);assert.deepEqual(approveRequests[0],approveRequests[1]);assert.equal(approveRequests[1].fields.date,confirmedDate);
  const confirmed=page.locator('#items .entry[data-item="'+item+'"]');await confirmed.waitFor();assert.ok((await confirmed.innerText()).includes(title));
  await shot(page,'lens-success');
  log('네트워크 승인 실패·동일 키 재시도·승인 지연·201',{item,status:201,key:approveRequests[1].key,attempts:approveRequests.length,db:txn()});
  const calendar=page.locator('.lens-confirmed a[href="/static/calendar.html"]');await enter(page,calendar);
  const boardDay=page.locator('#grid button[aria-label^="'+confirmedDate+' 확정"]');
  await enter(page,boardDay);const cal=page.locator('#items .entry[data-item="'+item+'"]');
  await cal.waitFor();await page.reload();await cal.waitFor();
  assert.equal(await cal.count(),1);assert.ok((await cal.innerText()).includes(title));assert.equal(await page.locator('#selected').innerText(),confirmedDate);
  await shot(page,'calendar-reloaded');
  const home=page.locator('#intake-nav a[href="/static/home.html"]:visible').last();await enter(page,home);
  const deadline=page.locator('#deadline[data-item="'+item+'"]');await deadline.waitFor();await page.reload();await deadline.waitFor();
  assert.equal(await deadline.count(),1);assert.equal(await deadline.innerText(),title);
  assert.ok((await page.locator('#deadline-time').innerText()).includes(confirmedDate));await shot(page,'home-reloaded');
  const board=(await get('/api/v1/planner')).items.filter(i=>i.proposal===id),cardItems=(await get('/api/v1/home/overview')).cards.deadline.filter(i=>i.id===item);
  assert.deepEqual(board.map(i=>i.id),[item]);assert.deepEqual(cardItems.map(i=>i.id),[item]);
  const after=txn();assert.equal(after.approvals,1);assert.equal(after.state,'approved');assert.deepEqual(after.ids,[item]);assert.equal(after.dispatches,0);
  const assistantPosts=browserPosts().filter(x=>x.path.startsWith('/api/v1/assistant/'));assert.deepEqual(assistantPosts,[]);assert.deepEqual(external,[]);
  log('달력 및 홈 새로고침 동일 ID·각 1행·AI 송신 0',{item,confirmedDate,calendarRows:board.length,homeRows:cardItems.length,
    outgoingAssistantPOST:assistantPosts.length,outgoingExternal:external.length,after,passed:true});
  console.log('PASS D09',label,project,item);
}
