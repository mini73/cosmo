const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {randomUUID}=require('node:crypto');
const {openTrial}=require('./browser.cjs');
async function run(folder) {
  const {page,context,browser,origin,external}=await openTrial(folder);
  const rows=[];
  try {
    for(const reduced of [false,true]) {
      await page.emulateMedia({reducedMotion:reduced?'reduce':'no-preference'});
      await page.goto(origin+'/static/brief.html');
      await page.locator('main[data-load="ready"]').waitFor();
      await page.evaluate(()=>{
        window.pulses=[];
        for(const type of ['animationstart','animationend'])document.addEventListener(type,event=>{
          if(event.animationName==='lens-ripple')window.pulses.push({type,seconds:event.elapsedTime,id:event.target.closest('[data-proposal]').dataset.proposal});
        });
      });
      const intake=await context.newPage();
      await intake.goto(origin);await intake.locator('#planner-permit').check();
      const tag=randomUUID().slice(0,8);
      const stored=intake.waitForResponse(r=>r.url().includes('/files/') && r.request().method()==='POST');
      await intake.locator('#files').setInputFiles({name:'D09-motion-'+tag+'.txt',mimeType:'text/plain',buffer:Buffer.from('새 연구 과제 '+tag+'\n제출 마감 2028-04-09')});
      const {version}=await (await stored).json();
      let proposal;
      for(let i=0;i<150&&!proposal;i++){
        const data=await (await context.request.get(origin+'/api/v1/planner')).json();
        proposal=data.proposals.find(p=>p.version===version);
        if(!proposal)await new Promise(resolve=>setTimeout(resolve,200));
      }
      assert.ok(proposal);await intake.close();await page.bringToFront();
      // Headless Chrome does not always report OS window focus when a second testing page is closed.
      await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
      await page.locator('#proposals [data-proposal="'+proposal.id+'"]').waitFor();
      if(!reduced)await page.waitForFunction(id=>window.pulses.some(e=>e.type==='animationend'&&e.id===id),proposal.id,{timeout:2200});
      await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
      await page.waitForTimeout(760);
      const events=await page.evaluate(()=>window.pulses);
      assert.equal(events.filter(e=>e.type==='animationstart').length,reduced?0:1);
      if(!reduced){assert.equal(events[1].id,proposal.id);assert.ok(Math.abs(events[1].seconds-.640)<.002);}
      rows.push({reduced,proposal:proposal.id,events,retained:await page.locator('#proposals [data-proposal="'+proposal.id+'"]').count()});
    }
    assert.deepEqual(external,[]);
    const dir=path.join(__dirname,'evidence/d09');fs.mkdirSync(dir,{recursive:true});
    fs.writeFileSync(path.join(dir,'motion.json'),JSON.stringify({rows,external},null,2)+'\n');
    console.log('PASS a new real proposal pulses once for 640ms; subsequent read and reduced motion create no pulse');
  }finally{await browser.close();}
}
run(process.argv[2]).catch(error=>{console.error(error);process.exitCode=1;});
