const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {randomUUID}=require('node:crypto');
const {openTrial}=require('./browser.cjs');

async function run(folder) {
  const {page,context,browser,origin,external}=await openTrial(folder);
  try {
    await page.goto(origin);
    await page.locator('#planner-permit').check();
    const suffix=randomUUID().slice(0,8);
    const upload=page.waitForResponse(r=>r.url().includes('/files/') && r.request().method()==='POST');
    await page.locator('#files').setInputFiles({name:'D08-dual-'+suffix+'.txt',mimeType:'text/plain',buffer:Buffer.from('시간표 과제 '+suffix+'\n제출 마감 2028-02-29')});
    const version=(await (await upload).json()).version;
    const planner=async()=>(await context.request.get(origin+'/api/v1/planner')).json();
    let proposal;
    for(let attempt=0;attempt<150&&!proposal;attempt++){
      proposal=(await planner()).proposals.find(p=>p.version===version);
      if(!proposal)await new Promise(resolve=>setTimeout(resolve,200));
    }
    assert.ok(proposal);
    const second=await context.newPage();
    async function edit(p,title,date){
      await p.goto(origin+'/static/brief.html?view=pending&source='+version);
      await p.locator('button[data-review="'+proposal.id+'"]').click();
      const dialog=p.locator('#editor');
      await dialog.locator('summary').click();
      await dialog.getByLabel('제목',{exact:true}).fill(title);
      await dialog.getByLabel('확정 날짜',{exact:true}).fill(date);
      return dialog;
    }
    const a=await edit(page,'A '+suffix,'2028-02-29'), b=await edit(second,'B '+suffix,'2028-03-01');
    const act=async(p,d)=>{
      const r=p.waitForResponse(r=>r.url().endsWith('/approve') && r.request().method()==='POST');
      await d.getByRole('button',{name:'승인하여 등록'}).click();
      return r;
    };
    await page.bringToFront();
    const committed=await act(page,a);assert.equal(committed.status(),201);
    const {item}=await committed.json();
    await a.waitFor({state:'hidden'});
    await second.bringToFront();
    const stale=await act(second,b);assert.equal(stale.status(),409);
    const wanted=await b.getByLabel('제목',{exact:true}).inputValue();assert.equal(wanted,'B '+suffix);
    await b.getByRole('button',{name:'확정 항목 확인'}).click();
    const alert=b.locator('[role="alert"]');
    await alert.filter({hasText:'A '+suffix}).waitFor();
    const msg=await alert.innerText();
    assert.ok(msg.includes('2028-02-29'));
    assert.ok(!msg.includes('B '+suffix));
    const final=(await planner()).items.filter(i=>i.proposal===proposal.id);
    assert.deepEqual(final.map(i=>i.id),[item]);assert.equal(final[0].fields.title,'A '+suffix);
    assert.deepEqual(external,[]);
    const dir=path.join(__dirname,'evidence/d08');
    await second.screenshot({path:path.join(dir,'two-edited-tabs.png')});
    fs.writeFileSync(path.join(dir,'two-edited-tabs.json'),JSON.stringify({proposal:proposal.id,item,originalTitle:'A '+suffix,
      refusedDraft:wanted,firstStatus:201,secondStatus:409,displayedSavedFields:msg,count:final.length,external},null,2)+'\n');
    console.log('PASS two differing browser drafts, 409, unsaved inputs preserved, only real saved fields reported');
  }finally{await browser.close();}
}
run(process.argv[2]).catch(e=>{console.error(e);process.exitCode=1;});
