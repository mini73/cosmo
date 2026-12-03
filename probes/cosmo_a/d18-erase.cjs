const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const {execFileSync}=require('node:child_process');
const {dayEvidence,openTrial}=require('./browser.cjs');
(async()=>{
 const folder=process.argv[2],dir=dayEvidence('d18');
 const backup=JSON.parse(fs.readFileSync(path.join(dir,'backup.json'))),restored=JSON.parse(fs.readFileSync(path.join(dir,'restore-before-erase.json')));
 assert.ok(restored.allHashesMatch && restored.point===backup.point);
 const cfg=JSON.parse(fs.readFileSync(path.join(folder,'trial.json'))),project=cfg.project;
 assert.equal(project,JSON.parse(fs.readFileSync(path.join(dir,'trial.json'))).project);
 const {browser,page,origin,external}=await openTrial(folder);
 const [keep,target]=backup.originals,root='/api/v1/retention/'+target.id;
 const row=list=>page.locator('#'+list+' > li[data-target="'+target.id+'"]'),dialog=page.locator('#review');
 const counts=[],states=[],tokens=[];
 try{
  await page.goto(origin+'/static/retention.html');await row('active').waitFor();
  await page.waitForFunction(()=>/^\d{4}-\d\d-\d\d$/.test(document.querySelector('#last-backup').textContent));
  page.on('response',async r=>{if(r.url()===origin+root+'/purge')counts.push(r.status());if(r.url()===origin+root+'/impact' && r.ok())tokens.push((await r.json()).confirmation)});
  await row('active').getByRole('button',{name:'휴지통으로'}).click();await row('trash').waitFor();
  assert.equal(counts.length,0);
  async function review(){await row('trash').getByRole('button',{name:'삭제 영향 확인'}).click();await dialog.waitFor();assert.equal(await dialog.locator('button:focus').innerText(),'취소')}
  await review();await page.keyboard.press('Escape');
  if(await dialog.evaluate(el=>el.open))assert.ok(await dialog.evaluate(el=>el.matches(':modal')));
  await dialog.waitFor({state:'hidden'});assert.equal(counts.length,0);
  await review();
  const csrf=(await (await page.request.get(origin+'/api/v1/status')).json()).csrf;
  for(const step of ['restore','trash'])assert.equal((await page.request.post(origin+root+'/'+step,{headers:{Origin:origin,'X-CSRF-Token':csrf},data:{}})).status(),200);
  await dialog.getByRole('button',{name:'영구 삭제',exact:true}).click();
  await page.waitForResponse(r=>r.url()===origin+root+'/purge' && r.status()===409);
  assert.equal((await page.request.get(origin+root+'/status')).status(),404);
  await review();
  let failRead=false;
  await page.route('**/api/v1/retention',r=>failRead?r.fulfill({status:503,json:{error:'합성 조회 오류'}}):r.continue());
  failRead=true;
  const accepted=page.waitForResponse(r=>r.url()===origin+root+'/purge' && r.status()===202);
  await dialog.getByRole('button',{name:'영구 삭제',exact:true}).dblclick();await accepted;
  await page.locator('#status').getByText(/상태를 확인하지 못/).waitFor();assert.doesNotMatch(await page.locator('#status').innerText(),/완료/);
  failRead=false;await page.locator('#refresh').click();
  const job=page.locator('#jobs [data-target="'+target.id+'"]');await job.getByText(/대기/).waitFor();
  states.push(await job.getAttribute('data-state'));await page.screenshot({path:path.join(dir,'accepted.png')});
  execFileSync('python3',['-B',path.join(__dirname,'trial.py'),'restart',folder],{stdio:'pipe'});
  const settle=async()=>{await page.locator('#refresh').click();};
  let recovered=false;
  for(let i=0;i<25 && !recovered;i++){try{recovered=(await page.request.get(origin+root+'/status')).ok()}catch{}if(!recovered)await new Promise(r=>setTimeout(r,200))}
  assert.equal((await (await page.request.get(origin+root+'/status')).json()).state,'queued');
  for(const state of ['cleanup','done']){
    execFileSync('docker',['exec',project+'-product-1','python','-c','from app.retention import step;from app.db import connect;from app.originals import Originals;assert step(connect,Originals("/state/originals"))'],{stdio:'pipe'});
    await settle();await page.locator('#jobs [data-target="'+target.id+'"][data-state="'+state+'"]').waitFor();states.push(state);
  }
  assert.deepEqual(states,['queued','cleanup','done']);assert.deepEqual(counts,[409,202]);
  const remaining=await page.request.get(origin+'/api/v1/originals/'+keep.id);
  assert.equal(crypto.createHash('sha256').update(await remaining.body()).digest('hex'),keep.sha256);
  assert.equal((await page.request.get(origin+'/api/v1/originals/'+target.id)).status(),410);
  const visible=await page.locator('body').innerText();for(const t of tokens)assert.ok(!visible.includes(t));assert.ok(!visible.includes('D18 synthetic remove'));
  assert.deepEqual(external,[]);await page.screenshot({path:path.join(dir,'completed.png')});
  fs.writeFileSync(path.join(dir,'erase.json'),JSON.stringify({id:target.id,states,posts:counts,unconfirmedClicks:0,restartedIn:'queued',keepHash:keep.sha256,removedResponse:410,tokenInVisibleUI:false,external},null,2)+'\n');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
