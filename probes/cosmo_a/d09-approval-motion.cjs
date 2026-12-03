const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {openTrial}=require('./browser.cjs');
async function run(folder){
  const {page,browser,origin,context,external,fixtures}=await openTrial(folder);
  try{
    await page.goto(origin+'/static/brief.html');
    await page.locator('main[data-load="ready"]').waitFor();
    const data=await (await context.request.get(origin+'/api/v1/planner')).json();
    const proposal=data.proposals.find(p=>p.state==='discovered' && p.version===fixtures.undated);
    assert.ok(proposal,'This check needs the fresh undated trial proposal');
    const before=Number(await page.locator('#confirmed-count').innerText());
    const spin=()=>page.locator('#editor > [role=status]').evaluate(e=>{const s=getComputedStyle(e,'::before');return {name:s.animationName,duration:s.animationDuration};});
    await page.locator('#proposals [data-review="'+proposal.id+'"]').click();
    assert.equal((await spin()).name,'none');
    const pattern='**/proposals/'+proposal.id+'/approve';
    let ready,release;
    const commit=new Promise(resolve=>{ready=resolve;});
    const held=new Promise(resolve=>{release=resolve;});
    await page.route(pattern,async route=>{const response=await route.fetch();ready(response.status());await held;await route.fulfill({response});});
    await page.getByRole('button',{name:'승인하여 등록'}).click();
    let active,reduced;
    try{
      assert.equal(await commit,201);active=await spin();assert.deepEqual(active,{name:'approval-spin',duration:'1.6s'});
      assert.equal(Number(await page.locator('#confirmed-count').innerText()),before);
      await page.emulateMedia({reducedMotion:'reduce'});reduced=await spin();assert.equal(reduced.name,'none');
    }finally{release();}
    await page.locator('#editor').waitFor({state:'hidden'});
    assert.equal(Number(await page.locator('#confirmed-count').innerText()),before+1);
    assert.equal((await spin()).name,'none');
    const items=(await (await context.request.get(origin+'/api/v1/planner')).json()).items.filter(i=>i.proposal===proposal.id);
    assert.equal(items.length,1);assert.equal(items[0].fields.date,null);assert.deepEqual(external,[]);
    const out=path.join(__dirname,'evidence/d09/approval-motion.json');
    fs.writeFileSync(out,JSON.stringify({proposal:proposal.id,item:items[0].id,serverStatus:201,active,reduced,
      beforeReply:before,afterReply:before+1,afterClose:'none',savedDate:null,external},null,2)+'\n');
    console.log('PASS committed response delayed; 1.6s only while pending, reduced/no rotation, confirmed count updates after reply');
  }finally{await browser.close();}
}
run(process.argv[2]).catch(error=>{console.error(error);process.exitCode=1;});
