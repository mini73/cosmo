const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { openTrial, waitForVisibleFrame } = require('./browser.cjs');

async function run(folder) {
  const { page, browser, fixtures, origin, external } = await openTrial(folder);
  const out=process.argv[3] || path.join(__dirname,'evidence/d07/views');
  fs.mkdirSync(out,{recursive:true});
  const states=[], notices=[];
  const pathToPlanner='/api/v1/planner';
  const pattern='**'+pathToPlanner;
  const view=origin+'/static/brief.html';
  const bad=[];
  page.on('pageerror',e=>bad.push(e.message));
  async function verifyNotice(width,phase,reason) {
    const record=await page.evaluate(reason=>{
      const regions=[...document.querySelectorAll('[role=status],[role=alert]')].filter(el=>el.checkVisibility() && el.innerText.includes(reason));
      return {occurrences:document.body.innerText.split(reason).length-1,regions:regions.map(el=>el.id),
        generalStatus:document.getElementById('status').innerText};
    },reason);
    assert.equal(record.occurrences,1);
    assert.deepEqual(record.regions,['planner-load']);
    assert.equal(record.generalStatus,'');
    notices.push({width,phase,...record});
  }
  async function capture(width,state) {
    await waitForVisibleFrame(page);
    const info=await page.evaluate(()=>{
      const rect=el=>{const {x,y,width,height}=el.getBoundingClientRect();return {x,y,width,height};};
      return {viewport:innerWidth,overflow:document.documentElement.scrollWidth-innerWidth,
        title:document.querySelector('h1').innerText,warning:[...document.querySelectorAll('#status,#planner-load')].map(el=>el.innerText).join(' ').trim(),
        proposals:document.querySelectorAll('#proposals .entry').length,pending:document.querySelector('#pending').textContent,
        list:rect(document.querySelector('#proposals')),chat:rect(document.querySelector('#chat')),
        reduced:matchMedia('(prefers-reduced-motion: reduce)').matches,editorOpen:!!document.querySelector('#editor[open]'),modal:!!document.querySelector('#editor:modal'),inlineProposal:document.querySelector('#editor[open]')?.closest('[data-proposal]')?.dataset.proposal || null};
    });
    assert.equal(info.overflow,0);
    await page.screenshot({path:path.join(out,state+'-'+width+'.png')});
    states.push({width,state,...info});
    return info;
  }
  try {
    for(const width of [1440,390]) {
      await page.setViewportSize({width,height:width===1440?980:844});
      await page.emulateMedia({reducedMotion:width===390?'reduce':'no-preference'});
      let release,arrived;
      const delay=new Promise(resolve=>{release=resolve;});
      const seen=new Promise(resolve=>{arrived=resolve;});
      const slow=async route=>{const real=await route.fetch();arrived(real.status());await delay;await route.fulfill({response:real});};
      await page.route(pattern,slow);
      await page.goto(view,{waitUntil:'domcontentloaded'});assert.equal(await seen,200);
      let loading;
      try {loading=await capture(width,'pending');} finally {release();}
      assert.match(loading.warning,/불러오|조회 중|읽는 중|확인 중/);
      assert.equal(loading.proposals,0);
      await page.locator('#proposals .entry').first().waitFor();
      await page.unroute(pattern,slow);
      const base=await capture(width,'base');assert.ok(base.proposals >= (process.argv[4] ? 1 : 3));
      const resp=await page.request.get(origin+pathToPlanner);
      const proposal=(await resp.json()).proposals.find(p=>p.id===fixtures.proposals[fixtures[process.argv[4] || 'version']]);
      assert.equal(proposal.state,'discovered');
      const card=page.locator('#proposals .entry').filter({hasText:proposal.draft.title}).first();
      await card.getByRole('button',{name:'검토',exact:true}).click();
      await page.locator('#editor[open] form').waitFor();
      const chosen=await capture(width,'success');assert.equal(chosen.editorOpen,true);
      if(proposal.needs_confirmed_date){assert.equal(chosen.inlineProposal,proposal.id);assert.equal(chosen.modal,false);}
      else assert.equal(chosen.modal,true);
      await page.keyboard.press('Escape');
      await page.locator('#editor').waitFor({state:'hidden'});
      let reason='합성 자료 조회 실패';
      const unavailable=route=>route.fulfill({status:503,json:{error:reason}});
      await page.route(pattern,unavailable);
      await page.reload();
      await page.waitForFunction(()=>[...document.querySelectorAll('#status,#planner-load')].some(el=>/실패|확인하지 못|불러오지 못/.test(el.textContent)));
      const failure=await capture(width,'failure');assert.equal(failure.proposals,0);
      await verifyNotice(width,'initial 503',reason);
      reason='합성 재조회 실패';
      const retry=page.getByRole('button',{name:'다시 불러오기'});
      const retried=page.waitForResponse(r=>new URL(r.url()).pathname===pathToPlanner && r.status()===503);
      await retry.press('Enter');
      await retried;
      await page.waitForFunction(reason=>document.getElementById('planner-load').innerText.includes(reason),reason);
      await verifyNotice(width,'retry 503',reason);
      await page.unroute(pattern,unavailable);
      const recovered=page.waitForResponse(r=>new URL(r.url()).pathname===pathToPlanner && r.status()===200);
      await retry.click();
      await recovered;
      await page.locator('#proposals .entry').first().waitFor();
      assert.equal(await page.locator('#planner-load').innerText(),'');
    }
    assert.deepEqual(external,[]);assert.deepEqual(bad,[]);
    fs.writeFileSync(path.join(out,'states.json'),JSON.stringify({states,notices,statuses:{pending:'held real 200',success:200,failure:'injected 503',retryFailure:'injected 503',retry:200},external,errors:bad},null,2)+'\n');
    console.log('PASS two widths, held real planner response, actual proposal review, 503 and retry');
  } finally {await browser.close();}
}
run(process.argv[2]).catch(e=>{console.error(e);process.exitCode=1;});
