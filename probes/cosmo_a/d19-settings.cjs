const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {dayEvidence,openTrial}=require('./browser.cjs');
(async()=>{
 const folder=process.argv[2],{page,browser,origin,external}=await openTrial(folder);
 const dir=dayEvidence('d19'),writes=[];
 try{
   page.on('request',r=>{if(r.method()==='POST')writes.push(new URL(r.url()).pathname)});
   await page.goto(origin+'/static/settings.html');await page.locator('#owner-state').getByText('잠금 해제됨').waitFor();
   const toggle=page.locator('#settings-motion');await toggle.waitFor();await toggle.check();
   for(const target of ['storage','accessibility','test','connection']){
     await page.locator('.settings-sections a[href="#'+target+'"]').click();
     await page.locator('[data-settings="'+target+'"]').waitFor();
     assert.equal(await page.locator('[data-settings]:visible').count(),1);
   }
   await page.reload();assert.ok(await toggle.isChecked());
   await page.locator('#document-permissions > summary').click();await page.locator('#permission-documents a').first().click();
   await page.waitForURL('**/static/evidence.html?*#permission');await page.goBack();await toggle.waitFor();
   await page.locator('a[href="/static/search.html#analysis"]').click();await page.waitForURL('**/static/search.html#analysis');
   assert.ok(await page.evaluate(()=>document.documentElement.hasAttribute('data-reduce-motion')));
   await page.goto(origin+'/static/space.html');await page.locator('#camera-tools > summary').click();
   assert.ok(await page.locator('#reduce').isChecked());assert.ok(await page.locator('#rotate').isDisabled());
   await page.locator('#reduce').uncheck();
   await page.goto(origin+'/static/settings.html#accessibility');assert.equal(await page.locator('#accessibility-motion').isChecked(),false);
   await page.emulateMedia({reducedMotion:'reduce'});await page.waitForFunction(()=>document.querySelector('#accessibility-motion').disabled);assert.ok(await page.locator('#accessibility-motion').isChecked());assert.ok(await page.locator('#accessibility-motion').isDisabled());
   assert.deepEqual(writes,[]);
   await page.locator('.settings-sections a[href="#connection"]').click();await page.locator('[data-lock-session]').click();
   await page.locator('#unlock').waitFor();assert.deepEqual(writes,['/lock']);
   assert.deepEqual(external,[]);fs.writeFileSync(path.join(dir,'settings.json'),JSON.stringify({sections:4,reentryPersisted:true,systemPreferenceApplied:true,documentLink:true,localSearch:true,rotateDisabled:true,writes,external},null,2)+'\n');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
