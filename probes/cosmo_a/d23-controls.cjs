// Additional D01 controls whose effects aren't all asserted by the existing screen suites.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {createHash,randomUUID} = require('node:crypto');
const {execFileSync} = require('node:child_process');
const {openTrial} = require('./browser.cjs');
const [folder,mode,out] = process.argv.slice(2);
(async()=>{
  const {browser,context,page,origin,fixtures:f,external}=await openTrial(folder);
  const checks=[];
  const L=s=>page.locator(s);
  const goto=uri=>page.goto(origin+uri);
  const api=async uri=>{
    const res=await page.request.get(origin+uri);assert.ok(res.ok(),uri);return res.json();
  };
  const waitText=(sel,text)=>L(sel).getByText(text,{exact:false}).first().waitFor();
  async function response(action,part,method='GET'){
    const pending=page.waitForResponse(r=>r.url().includes(part)&&r.request().method()===method);
    await action();return await pending;
  }
  async function nav(from,selector,to){
    await goto(from);
    await L(selector).click();
    await page.waitForURL(url=>url.pathname+url.hash===to || url.pathname===to);
    checks.push([selector,to]);
  }
  async function disclosure(sel,opened=true){
    const summary=L(sel),root=summary.locator('..');
    if(await root.evaluate(n=>n.open)===opened)await summary.click();
    await summary.click();assert.equal(await root.evaluate(n=>n.open),opened);
  }
  try {
    if((await page.request.get(origin+'/api/v1/session')).status()===401){
      await goto('/');await L('#owner-password').fill(JSON.parse(fs.readFileSync(path.join(folder,'trial.json'))).password);
      await L('#unlock [type=submit]').click();await page.waitForURL('**/static/home.html');
      await context.storageState({path:path.join(folder,'session.json')});
    }
    const evidence='/static/evidence.html?version='+f.version+'&generation=1';
    if(mode==='edit'){
      await goto(evidence);await disclosure('details:has(> #edit) > summary');
      const url='/api/v1/files/'+f.version+'/edits',old=await api(url);
      const fields={title:'D23 사본',tags:['D23-tag'],classification:['D23-class'],document_kind:'문서',topics:['주제'],courses:['수업'],projects:['프로젝트'],bundles:['묶음'],excluded:['D23-other'],document_date:'2026-12-01',note:'D23 note',summary:'D23 summary',ocr:'D23 보정'};
      for(const [name,value] of Object.entries(fields))await L('#edit [name="'+name+'"]').fill(String(value));
      assert.ok((await response(()=>L('#edit [type=submit]').click(),url,'POST')).ok());
      assert.deepEqual((await api(url)).fields,fields);
      await L('#reload-edit').click();await L('#edit:not([aria-busy=true])').waitFor();
      assert.equal(await L('#edit [name=title]').inputValue(),fields.title);
      const rule=L('#rule');await rule.locator('[name=scope]').selectOption('classification');
      for(const [key,value] of Object.entries({match_class:'D23-class',label:'D23-label',reason:'D23 verified'}))await rule.locator('[name="'+key+'"]').fill(value);
      await rule.locator('[name=excluded]').check();
      assert.ok((await response(()=>rule.locator('button').click(),'/rules','POST')).ok());
      assert.ok((await api(url)).rules.some(r=>r.includes('D23-label')&&r.includes(true)));
      await L('#merge [name=old]').fill('D23-tag');await L('#merge [name=new]').fill('D23-merged');
      assert.ok((await response(()=>L('#merge button').click(),'/tags/merge','POST')).ok());
      assert.deepEqual((await api(url)).fields.tags,['D23-merged']);
      assert.ok((await response(()=>L('#undo').click(),url,'POST')).ok());
      assert.ok((await api(url)).revision>old.revision);
      await disclosure('details:has(> #permission) > summary');
      await L('#permission [name=purpose]').selectOption('summary');await L('#permission [name=material]').selectOption('text');
      await L('#permission [name=background]').check();
      for(const choice of ['allow','deny']){
        const res=await response(()=>L('#permission [value="'+choice+'"]').click(),'/assistant/permission','POST');
        assert.ok(res.ok());assert.equal(res.request().postDataJSON().allowed,choice==='allow');
      }
      await disclosure('#doc-context > summary');await L('#doc-summaries').getByText(/요약/).first().waitFor();
      const download=page.waitForEvent('download');await L('#original').click();const item=await download;
      const digest=createHash('sha256').update(fs.readFileSync(await item.path())).digest('hex');assert.equal(digest,f.sha256);
      await nav(evidence,'a.intake-return','/');
      checks.push({editFields:13,stored:true,ruleAndMerge:true,permissionGrantedAndRevoked:true,original:digest});
    }
    if(mode==='office'){
      await goto('/');const file=path.join(__dirname,'../../generated/eval-005.docx');
      const old='D23-'+randomUUID(),fresh=old+'-edited';
      const originalBytes=execFileSync('python3',['-c',[
        'import sys,io,zipfile','out=io.BytesIO()',
        'with zipfile.ZipFile(sys.argv[1]) as source, zipfile.ZipFile(out,"w") as dest:',
        ' for name in source.namelist():',
        '  body=source.read(name)',
        '  if name=="word/document.xml": body=body.replace(b"GY-005 | Room 1005",sys.argv[2].encode())',
        '  dest.writestr(name,body,compress_type=zipfile.ZIP_DEFLATED)',
        'sys.stdout.buffer.write(out.getvalue())'].join('\n'),file,old]);
      await L('#collection').waitFor();await L('#files').setInputFiles({name:old+'.docx',mimeType:'application/octet-stream',buffer:originalBytes});
      const stored=L('#collected a[href*="/originals/"]').first();await stored.waitFor();const version=(await stored.getAttribute('href')).split('/').pop();
      async function extraction(v,expected) {
        for(let n=0;n<120;n++){
          const res=await page.request.get(origin+'/api/v1/extractions/'+v+'/1',{timeout:3000});
          if(res.ok() && (await res.json()).blocks.some(b=>b.text.includes(expected)))return;
          await new Promise(r=>setTimeout(r,250));
        }
        throw Error('Extraction did not contain requested Office text');
      }
      await extraction(version,old);const doc=(await api('/api/v1/map')).documents.find(d=>d.version===version).id;await goto('/static/evidence.html?version='+version+'&generation=1');
      await disclosure('#word-copy > summary');
      async function preview(){
        await L('#word-values [name=old]').fill(old);await L('#word-values [name=new]').fill(fresh);
        await L('#word-values button').click();await waitText('#word-diff',old+' → '+fresh);
      }
      await preview();await L('#word-cancel').click();assert.ok(await L('#word-apply').isDisabled());
      await preview();const saved=await response(()=>L('#word-apply').click(),'/files/','POST');
      assert.equal(saved.status(),201);await waitText('#word-status','새 버전을 저장했습니다');
      const copy=(await api('/api/v1/map')).documents.find(row=>row.id===doc).version;
      assert.notEqual(copy,version);
      const original=await (await page.request.get(origin+'/api/v1/originals/'+version)).body();
      assert.deepEqual(original,originalBytes);await extraction(copy,fresh);
      checks.push({original:version,copy,unchanged:true,copyReadback:true});
    }
    if(mode==='search'){
      await goto('/static/search.html');await disclosure('.filter-more > summary');
      const filter=L('#find');
      const values={format:'txt',origin:'file',status:'ready',tag:'D23',bundle:'B',axis:'topics',label:'L',unclassified:'1',personal:'1',scope:f.document,history:'1',derived:'1',date_kind:'document',start:'2026-01-01',end:'2026-12-31'};
      await L('#q').fill(f.query);
      for(const [key,value] of Object.entries(values)){
        const control=filter.locator('[name="'+key+'"]');const type=await control.evaluate(n=>n.type);
        const change=()=>type==='checkbox'?control.check():type==='select-one'?control.selectOption(value):control.fill(value);
        const expected=page.waitForResponse(r=>r.url().startsWith(origin+'/api/v1/search?')&&new URL(r.url()).searchParams.get(key)===value);
        await change();const r=await expected;assert.ok(r.ok(),key);checks.push([key,value]);
      }
      await L('#period').selectOption('7');assert.ok(await filter.locator('[name=start]').inputValue());
      await L('#sample').click();assert.equal(await L('#q').inputValue(),'WPA2');
      await filter.locator('[type=reset]').click();await page.waitForFunction(()=>!document.querySelector('#q').value);
      await L('[name=format]').fill('pdf');await L('#clear-filters').click();assert.equal(await L('[name=format]').inputValue(),'');
      await disclosure('#related > summary');await L('#q').fill(f.query);await L('#find [type=submit]').click();
      const result=L('#exact button').first();await result.click();
      for(const choice of ['wrong','correct','undo']){
        await result.click();const r=await response(()=>L('#'+choice).click(),'/search/feedback','POST');assert.ok(r.ok());
        await page.waitForFunction(()=>document.querySelector('.search-layout').dataset.state==='ready');
      }
      await L('#open-map').click();await page.waitForURL('**/static/space.html?**');await page.goBack();await result.click();
      await disclosure('#analysis > summary');await L('#add-source').click();
      const opt=L('#sources option').first();await opt.waitFor({state:'attached'});await L('#sources').selectOption(await opt.getAttribute('value'));
      await L('#send-image').check();await L('#sources').selectOption([]);assert.ok(!await L('#send-image').isChecked());await L('#sources').selectOption({index:0});
      await L('#range').fill('1');await L('#question').fill('D23 지역 시험');
      for(const op of ['ask','summary','classify','pause','resume','disconnect']){
        const r=await response(()=>L('#'+op).click(),'/assistant/'+op,'POST');
        assert.ok([200,400,403,409,422,503].includes(r.status()),op+' '+r.status());
        checks.push([op,r.status()]);
      }
      await L('#clear-sources').click();assert.equal(await L('#sources option').count(),0);await disclosure('#history-toggle > summary');
      assert.equal((await api('/api/v1/assistant/state')).dispatches,0);
    }
    if(mode==='links'){
      for(const [key,destination] of [['.tools a[href="/static/search.html"]','/static/search.html'],['.tools a[href="/"]','/'],['#review-link','/static/brief.html'],['[aria-labelledby=h-today] .actions a','/static/calendar.html'],['[aria-labelledby=h-todo] .actions a','/static/calendar.html#undated-section'],['[aria-labelledby=h-rep] .actions a','/static/space.html'],['[aria-labelledby=h-space] .actions a','/static/space.html']])await nav('/static/home.html',key,destination);
      for(const [section,dest] of [['connection','/'],['connection','/#subscription'],['connection','/static/search.html#analysis'],['storage','/static/retention.html'],['accessibility','/static/space.html'],['test','/static/demo.html']])
        await nav('/static/settings.html#'+section,'[data-settings="'+section+'"] a[href="'+dest+'"]',dest);
      await nav('/static/retention.html','main a[href="/static/demo.html"]','/static/demo.html');
      for(const [sel,to] of [['#retry','/#subscription'],['.actions a:first-child','/static/settings.html']])await nav('/auth/callback',sel,to);
      await goto('/static/demo.html');await L('#sample').click();await waitText('#doc-state','3건');
      await L('#ai').check();await waitText('#proposal-state','1건');await L('#failure').check();await waitText('#map-state','목록 보기');
      await L('#points').selectOption('100');await waitText('#map-state','100점');await page.reload();await waitText('#map-state','100점');
      await L('#reset').click();await L('#confirm [value=cancel]').click();await waitText('#doc-state','3건');
      await L('#reset').click();await L('#confirm [value=reset]').click();await waitText('#doc-state','0건');
      await nav('/static/demo.html','main a[href="/"]','/');
      checks.push({demoLocalPersistence:true});
    }
    if(mode==='map'){
      await goto('/');
      const sample=Array.from({length:55},(_,i)=>({name:'D23-map-'+i+'.txt',mimeType:'text/plain',buffer:Buffer.from('D23 map '+i)}));
      await L('#files').setInputFiles(sample);
      await page.waitForFunction(()=>document.querySelectorAll('#collected a[href*="/originals/"]').length===55,null,{timeout:120000});
      const map='/static/space.html?'+new URLSearchParams({document:f.document,version:f.version,generation:1});
      await goto(map);await L('#selection-open').waitFor();await L('#more-docs').click();assert.ok(await L('#docs li').count()>50);
      await L('#scope').selectOption('all');await L('#kind').selectOption('membership');
      await L('#more').click();assert.ok(await L('#edges li').count()>12);
      await L('#q').fill('D23-missing');await L('#query [type=submit]').click();await L('#show-selection').click();assert.equal(await L('#q').inputValue(),'');
      await L('#q').fill('D23-map-1');await L('#clear').click();assert.equal(await L('#q').inputValue(),'');
      await disclosure('details:has(> #legend) > summary');await L('#legend input').first().uncheck();await L('#reveal').click();assert.equal(await L('#legend input:not(:checked)').count(),0);
      await disclosure('#camera-tools > summary');await L('#reduce').check();assert.ok(await L('#rotate').isDisabled());await L('#reduce').uncheck();
      await L('#rotate').click();assert.equal(await L('#rotate').getAttribute('aria-pressed'),'true');
      await L('#speed').fill('7');await L('#stop').click();assert.equal(await L('#rotate').getAttribute('aria-pressed'),'false');
      await L('#front').click();await L('#depth').click();await L('#free').click();
      for(const direction of await L('#directions button').all())await direction.click();await L('#canvas').press('Escape');
      await L('#full').click();await page.waitForFunction(()=>document.querySelector('#full').getAttribute('aria-pressed')==='true');await L('#full').click();
      await L('#groups button').first().click();await L('#cancel').click();await page.waitForFunction(()=>document.querySelector('#cancel').disabled);
      await L('#groups button').first().click();await page.waitForFunction(()=>document.querySelector('#crumbs').children.length>1);
      await L('#back').click();await page.waitForFunction(()=>document.querySelector('#crumbs').children.length===1);
      await L('#home').click();await page.waitForFunction(()=>document.querySelector('#cancel').disabled);
      const layout=(await api('/api/v1/map')).layout;
      assert.ok((await response(()=>L('#rearrange').click(),'/layout/rearrange','POST')).ok());
      assert.notEqual((await api('/api/v1/map')).layout,layout);
      assert.ok((await response(()=>L('#undo').click(),'/layout/undo','POST')).ok());assert.equal((await api('/api/v1/map')).layout,layout);
      await L('#display').click();await L('#fallback #docs').waitFor();await L('#display').click();assert.ok(await L('#canvas').isVisible());
      checks.push({uploaded:55,documentPage:50,edgePage:12,layoutRestored:true,directions:6});
    }
    if(mode==='tools'){
      await goto('/');await L('#collection').waitFor();await L('#status').click();await L('#system-status').getByText(/./).waitFor();
      await disclosure('#history > summary');assert.ok((await response(()=>L('#reload-history').click(),'/collection')).ok());
      await disclosure('#url-panel > summary');await L('#public-url').fill('https://cosmo.example/test.vtt');await L('#caption-rights').check();
      await L('#public-url').fill('https://cosmo.example/other.vtt');assert.ok(!await L('#caption-rights').isChecked());
      // Integration with the local subscription broker is tested independently. This simulated expired state exercises its UI.
      await page.route('**/api/v1/subscription/state',r=>r.fulfill({json:{requires_signin:true,connected:false}}));
      await disclosure('#subscription > summary');await waitText('#subscription-status','재로그인');
      const dis=await response(()=>L('#subscription-disconnect').click(),'/assistant/disconnect','POST');assert.equal(dis.status(),503);await waitText('#subscription-status','확인');assert.equal((await api('/api/v1/assistant/state')).saved_grants,0);
      await page.unroute('**/api/v1/subscription/state');
      const start=await response(()=>L('#subscription-start').click(),'/subscription/start','POST');assert.ok(start.status()>=400);
      await L('#subscription-status').getByText(/오류|실패|없|사용|연결|불가/).waitFor();
      await goto('/static/home.html');
      const rail=await L('#intake-nav a').evaluateAll(els=>els.map(e=>e.getAttribute('href')));
      for(let n=0;n<rail.length;n++){await goto('/static/home.html');await L('#intake-nav a').nth(n).click();await page.waitForURL(origin+rail[n]);} checks.push({railDestinations:rail});
      checks.push({subscriptionStartWithoutBroker:start.status(),expiredStateFixture:true});
    }
    if(mode==='late'){
      await page.route('**/api/v1/home/overview',r=>r.fulfill({status:503,json:{error:'D23 offline'}}),{times:1});
      await goto('/static/home.html');await L('#retry-home').click();await L('#overview').waitFor();
      const deadline=await L('#deadline-calendar').getAttribute('href');
      assert.ok(await L('#deadline-calendar').isVisible());
      await L('#deadline-calendar').click();await page.waitForURL(origin+deadline);
      await waitText('#month',/\d{4}-\d{2}/);const month=await L('#month').innerText();await L('#prev').click();assert.notEqual(await L('#month').innerText(),month);
      await L('#next').click();assert.equal(await L('#month').innerText(),month);await L('#today').click();
      await L('#show-undated').uncheck();assert.ok(await L('#undated-section').isHidden());await L('#show-undated').check();
      await L('#candidates').check();assert.ok(await L('#candidate-section').isVisible());
      await L('#kind').selectOption('task');await L('#manual').click();await L('#editor:modal').waitFor();await page.keyboard.press('Escape');
      await page.setViewportSize({width:390,height:844});
      await page.route('**/api/v1/search?**',r=>r.fulfill({status:503,json:{error:'D23 offline'}}),{times:1});
      await goto('/static/search.html');await L('#retry-search').click();await L('.search-layout[data-state=ready]').waitFor();
      await L('#q').fill(f.query);await L('#find [type=submit]').click();
      const result=L('#exact button').first();await result.click();await L('#return-list').click();assert.ok(await result.evaluate(el=>document.activeElement===el));
      await result.click();await L('#open').click();await page.waitForURL('**/static/evidence.html?**');await L('#back-search').click();await page.waitForURL('**/static/search.html**');
      await goto('/static/brief.html');await disclosure('#local-tools > summary');await L('#source').selectOption(f.version);
      const planner=()=>api('/api/v1/planner'), allowed=async()=>(await planner()).sources.find(s=>s.version===f.version).allowed;
      const before=await allowed();const root='/planner/sources/'+f.version;
      for(const expected of [!before,before]){
        const r=await response(()=>L('#permit').click(),root,'POST');assert.ok(r.ok());assert.equal(await allowed(),expected);
        await L('#permit').getByText(expected?'자료 허용 취소':'비서에 자료 허용').waitFor();
      }
      assert.ok((await L('#analysis-state').innerText()).length>0);
      await L('#local-tools a[href="/static/search.html#analysis"]').click();await page.waitForURL('**/static/search.html#analysis');
      await goto('/static/settings.html');await disclosure('#document-permissions > summary');await L('#permission-documents a').first().click();await page.waitForURL('**/static/evidence.html?**');
      await goto('/static/retention.html');
      const candidate=L('#active [data-target="'+f.undated+'"]');
      await candidate.getByRole('button',{name:'휴지통으로'}).click();
      const trash=L('#trash [data-target="'+f.undated+'"]');await trash.getByRole('button',{name:'삭제 영향 확인'}).click();
      await L('#review [value=cancel]').click();await L('#review').waitFor({state:'hidden'});await trash.getByRole('button',{name:'복원'}).click();await candidate.waitFor();
      checks.push({homeRetried:true,searchRetried:true,sourcePermissionRestored:before,trashCancelReturnedToActive:true});
      await goto('/');await L('#collection').waitFor();await L('#lock').click();await L('#unlock:visible').waitFor();assert.equal((await page.request.get(origin+'/api/v1/session')).status(),401);
    }
    assert.deepEqual(external,[]);
    fs.writeFileSync(path.join(out,mode+'.json'),JSON.stringify({mode,checks,external},null,2)+'\n');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
