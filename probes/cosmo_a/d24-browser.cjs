const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {createHash}=require('node:crypto');
const [folder,source,phase,staticHash,dest]=process.argv.slice(2);
const cfg=JSON.parse(fs.readFileSync(path.join(folder,'trial.json')));
const {ids,before}=JSON.parse(fs.readFileSync(source));
assert.match(cfg.project,/^cosmo-a-[0-9a-f]{16}$/);
assert.ok(cfg.port>1024 && cfg.port!==8765 && cfg.origin==='http://127.0.0.1:'+cfg.port);
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
(async()=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{
    const context=await browser.newContext(),outside=[];
    await context.route('**/*',r=>{
      if(new URL(r.request().url()).origin===cfg.origin)return r.continue();
      outside.push(new URL(r.request().url()).hostname);return r.abort();
    });
    const p=await context.newPage();p.setDefaultTimeout(12000);
    await p.goto(cfg.origin);await p.locator('#owner-password').fill(cfg.password);await p.locator('#unlock [type=submit]').click();
    await p.waitForFunction(()=>!document.querySelector('#collection') || !document.querySelector('#collection').hidden);
    const resource=await p.request.get(cfg.origin+'/static/brief.html');assert.equal(resource.status(),200);assert.equal(digest(await resource.body()),staticHash);
    const originals={};
    for(const v of ids.versions){
      const r=await p.request.get(cfg.origin+'/api/v1/originals/'+v);assert.equal(r.status(),200);
      originals[v]=digest(await r.body());
    }
    assert.deepEqual(originals,before.originals);
    await p.goto(cfg.origin+'/static/search.html');await p.locator('#q').fill('RoundTripCosmo');await p.locator('#find [type=submit]').click();
    await p.locator('#exact button').first().click();
    const open=p.locator('#open'),target=new URL(await open.getAttribute('href'),cfg.origin);
    assert.equal(target.searchParams.get('version'),ids.versions[0]);assert.equal(target.searchParams.get('generation'),'3');
    await open.click();await p.locator('#block-2').getByText(/RoundTripCosmo/).first().waitFor();
    if(phase==='candidate'){
      const masked=await(await p.request.get(cfg.origin+'/api/v1/assistant/history')).json();
      assert.equal(masked.records.length,1);assert.equal(masked.records[0].answer,null);
      const {csrf}=await(await p.request.get(cfg.origin+'/api/v1/status')).json();
      const grant=await p.request.post(cfg.origin+'/api/v1/assistant/permission',{headers:{Origin:cfg.origin,'X-CSRF-Token':csrf},
        data:{version:ids.versions[0],generation:3,purpose:'ask',material:'text',background:false,allowed:true}});
      assert.ok(grant.ok());
    }
    await p.goto(cfg.origin+'/static/search.html');await p.locator('#history-toggle > summary').click();
    const cite=p.locator('#answers a').filter({hasText:'RoundTripCosmo 원문 근거'});await cite.first().click();
    assert.equal(new URL(p.url()).hash,'#block-2');assert.equal(new URL(p.url()).searchParams.get('version'),ids.versions[0]);
    assert.equal(new URL(p.url()).searchParams.get('generation'),'3');await p.locator('#block-2').getByText(/RoundTripCosmo/).first().waitFor();
    assert.equal(await p.locator('#page-index a[aria-current=page]').innerText(),'2쪽');
    await p.screenshot({path:path.join(dest,phase+'-citation.png')});
    await p.goto(cfg.origin+'/static/brief.html');await p.locator('#items').getByText(/소유자 확정 항목/).first().waitFor();
    const state=await(await p.request.get(cfg.origin+'/api/v1/planner')).json();
    const items=state.items.filter(i=>i.id===ids.item&&i.proposal===ids.proposal);assert.equal(items.length,1);assert.equal(items[0].fields.date,'2026-12-04');
    await p.goto(cfg.origin+'/static/calendar.html?day=2026-12-04');await p.locator('#items').getByText(/소유자 확정 항목/).first().waitFor();
    await p.screenshot({path:path.join(dest,phase+'-calendar.png')});
    assert.equal((await(await p.request.get(cfg.origin+'/api/v1/assistant/state')).json()).dispatches,0);
    assert.deepEqual(outside,[]);
    fs.writeFileSync(path.join(dest,phase+'.json'),JSON.stringify({phase,uiSha256:staticHash,originals,version:ids.versions[0],generation:3,block:2,page:2,proposal:ids.proposal,item:ids.item,date:items[0].fields.date,confirmed:1,external:outside,chrome:browser.version()},null,2)+'\n');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
