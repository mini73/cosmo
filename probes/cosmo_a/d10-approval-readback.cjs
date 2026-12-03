const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {randomUUID}=require('node:crypto');
const {execFileSync}=require('node:child_process');
const {openTrial}=require('./browser.cjs');
const [folder,mode]=process.argv.slice(2);
assert.ok(['red','green','green-lost'].includes(mode));
const project=JSON.parse(fs.readFileSync(path.join(folder,'trial.json'))).project;
assert.match(project,/^cosmo-a-[a-f0-9]{16}$/);
const output=process.argv[4] || path.join(__dirname,'evidence/d10');
function gate(){let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};}
async function run(){
  fs.mkdirSync(output,{recursive:true});
  const {browser,page,context,origin,external}=await openTrial(folder);
  try{
    const tag=randomUUID().slice(0,8),name='D10-approval-'+tag+'.txt',day=mode==='green-lost'?'2028-12-07':'2028-12-06';
    const original='D10 '+tag+' 과제',updated='D10 '+tag+' 일정 수정';
    await page.goto(origin);await page.locator('#planner-permit').check();
    const stored=page.waitForResponse(r=>r.url().includes('/files/')&&r.request().method()==='POST');
    await page.locator('#files').setInputFiles({name,mimeType:'text/plain',buffer:Buffer.from(original+'\n제출 마감 '+day)});
    const {version}=await (await stored).json();await page.locator('#collected a').filter({hasText:name}).waitFor();
    let proposal;
    for(let i=0;i<120&&!proposal;i++){
      const data=await (await context.request.get(origin+'/api/v1/planner')).json();proposal=data.proposals.find(p=>p.version===version);
      if(!proposal)await new Promise(r=>setTimeout(r,150));
    }
    assert.ok(proposal&&proposal.state==='discovered');
    await page.goto(origin+'/static/brief.html?view=pending&source='+version);
    await page.locator('[data-review="'+proposal.id+'"]').click();
    const form=page.locator('#editor');await form.getByText('제안 내용 편집',{exact:true}).click();
    await form.getByLabel('제목',{exact:true}).fill(original);const committed=gate(),release=gate();
    const postPath='**/api/v1/planner/proposals/'+proposal.id+'/approve';
    let item,firstStatus;const receipts=[];
    page.on('response',r=>{if(r.url().includes('/actions/'))receipts.push({status:r.status(),proposal:proposal.id});});
    await page.route(postPath,async r=>{
      const response=await r.fetch();firstStatus=response.status();item=(await response.json()).item;committed.resolve();
      await release.promise;return mode==='green-lost'?r.abort('failed'):r.fulfill({response});
    });
    await form.locator('[type=submit]').click();await committed.promise;assert.equal(firstStatus,201);
    const cal=await context.newPage();cal.setDefaultTimeout(7500);
    try{
      await cal.goto(origin+'/static/calendar.html?day='+day);
      await cal.locator('#items [data-item="'+item+'"]').getByRole('button',{name:'편집'}).click();
      const dialog=cal.locator('#editor');await dialog.getByLabel('제목',{exact:true}).fill(updated);
      const changed=cal.waitForResponse(r=>r.url().endsWith('/items/'+item+'/edit'));
      await dialog.locator('[type=submit]').click();assert.equal((await changed).status(),200);await dialog.waitFor({state:'hidden'});
    }finally{release.resolve();}
    await page.bringToFront();
    await page.waitForFunction(()=>!document.querySelector('#editor').open || document.querySelector('#editor [role=alert]')?.textContent.match(/다른 (내용|요청)/));
    const visibleConflict=await form.isVisible() && /다른 (내용|요청)/.test(await form.locator('[role=alert]').innerText());
    const message=visibleConflict?await form.locator('[role=alert]').innerText():await page.locator('#status').innerText();
    assert.match(proposal.id,/^[0-9a-f-]{36}$/);
    const query="SELECT json_build_object('item',i.id,'approvalSnapshot',a.confirmed->>'title','currentCalendarTitle',i.fields->>'title','itemRevision',i.revision,'approvalRevision',a.revision,'itemRows',(SELECT count(*) FROM planner_item WHERE proposal=a.proposal)) FROM planner_approval a JOIN planner_item i ON i.id=a.item WHERE a.proposal='"+proposal.id+"'";
    const db=JSON.parse(execFileSync('docker',['exec',project+'-db-1','psql','-XAt','-U','postgres','-c',query],{encoding:'utf8'}));
    assert.equal(db.item,item);assert.equal(db.approvalSnapshot,original);assert.equal(db.currentCalendarTitle,updated);assert.equal(db.itemRows,1);assert.deepEqual(external,[]);
    fs.writeFileSync(path.join(output,'approval-readback-'+mode+'.json'),JSON.stringify({project,version,proposal:proposal.id,
      order:['A approval commits 201, browser response held','B edits confirmed item 200',mode==='green-lost'?'201 reply lost; A reads planner and key receipt':'A receives original 201 and reads planner'],receipts,visibleConflict,message,db},null,2)+'\n');
    await page.screenshot({path:path.join(output,'approval-readback-'+mode+'.png')});
    assert.equal(visibleConflict,mode==='red');
    if(mode!=='red'){assert.ok(message.includes('승인이 반영'));assert.ok(message.includes(updated));}
    if(mode==='green-lost')assert.equal(receipts.at(-1)?.status,200);
    console.log(mode,visibleConflict,message);
  }finally{await browser.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
