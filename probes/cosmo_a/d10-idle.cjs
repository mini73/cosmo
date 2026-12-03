const fs=require('node:fs');
const path=require('node:path');
const {spawn,execFileSync}=require('node:child_process');
const assert=require('node:assert/strict');
const {setTimeout:delay}=require('node:timers/promises');
const {openTrial}=require('./browser.cjs');

async function run(folder,out){
  const {project}=JSON.parse(fs.readFileSync(path.join(folder,'trial.json')));
  assert.match(project,/^cosmo-a-[0-9a-f]{16}$/);
  const {browser,context,page,origin,fixtures,external}=await openTrial(folder);
  const args=['exec','-i',project+'-db-1','psql','-XqAt','-v','ON_ERROR_STOP=1','-U','postgres'];
  const sql=query=>execFileSync('docker',[...args,'-c',query],{encoding:'utf8'}).trim();
  const activity=()=>sql('SELECT extract(epoch from last_seen) FROM owner WHERE id=1');
  const lock=spawn('docker',args,{stdio:['pipe','ignore','inherit']});
  const counts={};let first401=0;
  try{
    assert.match(fixtures.version,/^[a-f0-9-]{36}$/);
    lock.stdin.write('SELECT pg_advisory_lock(901101,2);\n');
    lock.stdin.write("UPDATE planner_source SET last_generation=0 WHERE version='"+fixtures.version+"';\n");
    const intake=await context.newPage();
    context.on('response',reply=>{
      const u=new URL(reply.url()),req=reply.request();
      if(u.origin!==origin)return;
      if(req.headers()['x-cosmo-background']==='1'){
        const key=u.pathname.includes('review-context')?'review-context':u.pathname;
        counts[key]=(counts[key]||0)+1;
      }
      if(reply.status()===401 && !first401)first401=Date.now();
    });
    await intake.goto(origin+'/');await intake.locator('#planner-permit').check();
    await intake.locator('input[type=file]').first().setInputFiles({name:'idle-fixture.txt',mimeType:'text/plain',buffer:Buffer.from('합성 검토 자료 12월 7일 제출')});
    await intake.locator('#collected a').filter({hasText:'idle-fixture.txt'}).waitFor();
    await page.goto(origin+'/static/brief.html');
    await page.locator('#proposals [data-review]').first().waitFor();
    await delay(7000);
    const before=activity();
    // A normal owner action must still renew the server session.
    await context.request.get(origin+'/api/v1/planner');
    const start=activity(),began=Date.now();assert.ok(Number(start)>Number(before));
    const samples=[];
    while(Date.now()-began<935000){
      await delay(3500);
      const actual=activity();
      if(samples.length===0 || Date.now()-samples.at(-1).time>=60000)samples.push({time:Date.now(),seconds:Math.round((Date.now()-began)/1000),unchanged:actual===start});
      assert.equal(actual,start,'background requests touched the activity clock');
      if(first401 && Date.now()-began>=900000 && (await page.locator('#owner-password').isVisible()) && (await intake.locator('#owner-password').isVisible()))break;
    }
    const seconds=(Date.now()-began)/1000;
    const response=await context.request.get(origin+'/api/v1/session');
    const locked=await Promise.all([page,intake].map(p=>p.locator('#owner-password').isVisible()));
    const report={project,wallSeconds:seconds,firstExpirySeconds:(first401-began)/1000,sessionStatus:response.status(),locked,counts,samples,external:external.length};
    fs.writeFileSync(out,JSON.stringify(report,null,2)+'\n');
    assert.ok(seconds>=900 && response.status()===401 && locked.every(Boolean));
    assert.ok(counts['/api/v1/planner']>10 && counts['/api/v1/collection']>10 && counts['review-context']>10);
    assert.equal(external.length,0);console.log('PASS real idle interval, three passive readers, both pages locked',seconds);
  }finally{
    lock.stdin.end('SELECT pg_advisory_unlock(901101,2);\n\\q\n');
    await browser.close();
  }
}
run(process.argv[2],process.argv[3]).catch(e=>{console.error(e);process.exitCode=1;});
