const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {randomUUID}=require('node:crypto');
const {execFileSync}=require('node:child_process');
const {openTrial}=require('./browser.cjs');

async function run(folder){
  const {project}=JSON.parse(fs.readFileSync(path.join(folder,'trial.json')));
  const {browser,context,page,origin,external}=await openTrial(folder);
  try{
    const id=randomUUID().slice(0,8),name='D10-reader-'+id+'.txt';
    const firstTag='D10-first-'+id,secondTag='D10-second-'+id;
    await page.goto(origin);await page.locator('#collection').waitFor();
    const stored=page.waitForResponse(r=>r.url().includes('/files/')&&r.request().method()==='POST');
    await page.locator('#files').setInputFiles({name,mimeType:'text/plain',buffer:Buffer.from('원문 편집 검토\n사용자 메모의 근거')});
    const {version,generation}=await (await stored).json();
    assert.match(version,/^[\da-f-]{36}$/);assert.ok(generation>0);
    const edits='/api/v1/files/'+version+'/edits',rules='/api/v1/files/'+version+'/rules';
    const extraction='/api/v1/extractions/'+version+'/'+generation;
    const address=origin+'/static/evidence.html?version='+version+'&generation='+generation+'#block-2';
    const wait=(p,pathname,method)=>p.waitForResponse(r=>new URL(r.url()).pathname===pathname && r.request().method()===method);
    const pattern='**'+extraction;
    const unavailable=r=>r.fulfill({status:503,json:{error:'합성 원문 조회 실패'}});
    const sql=q=>execFileSync('docker',['exec',project+'-db-1','psql','-XAt','-U','postgres','-v','ON_ERROR_STOP=1','-c',q],{encoding:'utf8'}).trim();
    const snapshot=()=>JSON.parse(sql("SELECT json_build_object('revision',revision,'note',fields->>'note','tags',fields->'tags') FROM annotations WHERE version='"+version+"'"));
    const focus=()=>page.evaluate(()=>document.activeElement.closest('#blocks li')?.id || document.activeElement.id || document.activeElement.tagName);
    for(let i=0;i<60;i++){
      const resp=await context.request.get(origin+extraction);
      if(resp.ok() && (await resp.json()).blocks.length>=2)break;
      await new Promise(resolve=>setTimeout(resolve,200));
    }
    await page.route(pattern,unavailable);
    await page.goto(address);
    const retry=page.locator('#retry-source');
    await retry.waitFor();
    const refused=wait(page,extraction,'GET');await retry.press('Enter');assert.equal((await refused).status(),503);
    await page.waitForFunction(()=>document.activeElement.id==='retry-source');
    await page.unroute(pattern,unavailable);
    const recovered=wait(page,extraction,'GET');await retry.press('Enter');assert.equal((await recovered).status(),200);
    await page.waitForFunction(()=>document.activeElement.closest('#blocks li')?.id==='block-2');
    const retrySuccess=await focus();
    await page.route(pattern,unavailable,{times:1});
    await page.reload();await retry.waitFor();
    let release,arrived;
    const gate=new Promise(r=>{release=r;});
    const seen=new Promise(r=>{arrived=r;});
    await page.route(pattern,async r=>{
      const actual=await r.fetch();arrived(actual.status());await gate;await r.fulfill({response:actual});
    },{times:1});
    const resumed=wait(page,extraction,'GET');
    await retry.press('Enter');assert.equal(await seen,200);
    const other=page.locator('#back-search');await other.focus();release();assert.equal((await resumed).status(),200);
    await page.locator('#block-2[aria-current=location]').waitFor();
    assert.equal(await focus(),'back-search');

    async function openForm(p){
      const summary=p.getByText('자료 설명과 사용자 편집',{exact:true});
      await summary.click();
      await p.waitForFunction(()=>/사용자 편집 \d+판/.test(document.getElementById('edit-status').innerText));
    }
    async function postAndReload(p,endpoint,action,expected=200){
      const post=wait(p,endpoint,'POST');
      const read=expected===200 ? wait(p,edits,'GET') : null;
      await action();
      assert.equal((await post).status(),expected);
      if(read)assert.equal((await read).status(),200);
      await p.waitForFunction(()=>document.getElementById('edit').getAttribute('aria-busy')==='false');
    }
    const note=p=>p.locator('#edit [name=note]'),tags=p=>p.locator('#edit [name=tags]');
    const save=p=>p.locator('#edit button[type=submit]').click();
    const rule=page.locator('#rule'),merge=page.locator('#merge');
    const ruleAction=label=>async()=>{
      await rule.locator('[name=label]').fill(label);await rule.locator('[name=reason]').fill('D10 검토');
      await rule.getByRole('button',{name:'규칙 저장'}).click();
    };
    await openForm(page);
    await note(page).fill('첫 메모');await tags(page).fill(firstTag);
    await postAndReload(page,edits,()=>save(page));
    const initial=snapshot();
    await note(page).fill('보존할 로컬 초안');
    await postAndReload(page,rules,ruleAction('규칙1-'+id));
    assert.equal(await note(page).inputValue(),'보존할 로컬 초안');
    const afterRule=snapshot();assert.deepEqual(afterRule,initial);
    await merge.locator('[name=old]').fill(firstTag);await merge.locator('[name=new]').fill(secondTag);
    await postAndReload(page,'/api/v1/tags/merge',()=>merge.getByRole('button',{name:'이름 통합'}).click());
    const afterMerge=snapshot();assert.equal(afterMerge.revision,initial.revision+1);
    assert.deepEqual(afterMerge.tags,[secondTag]);assert.equal(afterMerge.note,initial.note);
    assert.equal(await note(page).inputValue(),'보존할 로컬 초안');assert.equal(await tags(page).inputValue(),secondTag);
    await postAndReload(page,edits,()=>save(page));
    const saved=snapshot();assert.equal(saved.note,'보존할 로컬 초안');assert.deepEqual(saved.tags,[secondTag]);
    await note(page).fill('겹친 로컬 초안');
    const second=await context.newPage();
    await second.goto(address);await openForm(second);await note(second).fill('다른 탭이 먼저 저장한 메모');
    await postAndReload(second,edits,()=>save(second));await second.close();
    await postAndReload(page,rules,ruleAction('규칙2-'+id));
    assert.match(await page.locator('#edit-status').innerText(),/서버에서도 바뀌었/);
    assert.equal(await note(page).inputValue(),'겹친 로컬 초안');
    await postAndReload(page,edits,()=>save(page),409);
    const conflict=snapshot();assert.equal(conflict.note,'다른 탭이 먼저 저장한 메모');assert.equal(conflict.revision,saved.revision+1);
    assert.equal(await note(page).inputValue(),'겹친 로컬 초안');
    assert.deepEqual(external,[]);
    const out={chrome:browser.version(),project,version,generation,focus:{second503:'retry-source',success:retrySuccess,movedWhilePending:'back-search'},
      initial,afterRule,afterMerge,saved,conflict,conflictStatus:409,preservedDraft:'겹친 로컬 초안',external};
    const outFile=process.argv[3]||path.join(__dirname,'evidence/d10/reader-interface-live.json');
    fs.writeFileSync(outFile,JSON.stringify(out,null,2)+'\n');
    console.log('PASS reader retry focus, preserved draft, merged revision and conflicting second editor in real PostgreSQL');
  }finally{await browser.close();}
}
run(process.argv[2]).catch(e=>{console.error(e);process.exitCode=1;});
