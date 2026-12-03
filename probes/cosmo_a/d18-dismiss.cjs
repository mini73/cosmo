const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {dayEvidence,openTrial}=require('./browser.cjs');
(async()=>{
 const {page,browser,origin,external}=await openTrial(process.argv[2]);
 const dir=dayEvidence('d18'),id=JSON.parse(fs.readFileSync(path.join(dir,'backup.json'))).originals[0].id;
 try{
  await page.goto(origin+'/static/retention.html');
  const row=name=>page.locator('#'+name+' [data-target="'+id+'"]');
  await page.waitForFunction(()=>document.querySelector('#trash-count').textContent.includes('건'));
  if(await row('trash').count()){await row('trash').getByRole('button',{name:'복원'}).click();await row('active').waitFor();}
  await row('active').getByRole('button',{name:'휴지통으로'}).click();await row('trash').getByRole('button',{name:'삭제 영향 확인'}).click();
  await page.locator('#review:modal').waitFor();
  let purge=0;page.on('request',r=>{if(r.url().endsWith('/purge'))purge++});
  await page.evaluate(()=>{window.behind=0;document.addEventListener('click',e=>{if(!e.target.closest('dialog'))window.behind++},true)});
  await page.keyboard.press('Escape');
  assert.ok(await page.locator('#review').evaluate(d=>d.matches(':modal') && d.hasAttribute('data-closing')));
  await page.mouse.click(40,42);await page.locator('#review').waitFor({state:'hidden'});
  const outside=await page.evaluate(()=>window.behind);assert.equal(outside,0);assert.equal(purge,0);
  assert.ok(await row('trash').getByRole('button',{name:'삭제 영향 확인'}).evaluate(b=>b===document.activeElement));
  await row('trash').getByRole('button',{name:'복원'}).click();await row('active').waitFor();
  assert.deepEqual(external,[]);fs.writeFileSync(path.join(dir,'dismiss.json'),JSON.stringify({outside,purge,focusReturned:true,external})+'\n');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
