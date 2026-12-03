const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {dayEvidence,openTrial,waitForVisibleFrame} = require('./browser.cjs');
async function check(folder,phase='after') {
  const dir=dayEvidence('d11');
  fs.mkdirSync(dir,{recursive:true});
  const {browser,page,origin,external}=await openTrial(folder,{storageState:undefined});
  const results=[];
  try {
    for(const width of [1440,390]) {
      await page.setViewportSize({width,height:width===390?844:980});
      await page.goto(origin);
      await page.locator('#unlock').waitFor();
      await waitForVisibleFrame(page);
      const rect=async sel=>{const {x,y,width:w,height:h}=await page.locator(sel).boundingBox();return {x,y,w,h}};
      const form=await rect('#unlock'),password=await rect('#owner-password'),eye=await rect('#show-password');
      await page.screenshot({path:path.join(dir,phase+'-'+width+'.png')});
      await page.locator('#status').click();
      await page.waitForFunction(()=>document.querySelector('#system-status').textContent.length>0);
      const status=await page.locator('#system-status').innerText();
      const redundantLock=await page.locator('#lock').isVisible();
      const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth);
      results.push({width,form,password,eye,status,redundantLock,overflow});
      if(phase!=='before'){
        assert.match(status,/먼저 잠금을 해제/);assert.equal(overflow,false);assert.equal(redundantLock,false);
        assert.equal(password.y,eye.y);assert.ok(eye.h>=44 && eye.w>=44);
        if(width===1440)assert.equal(form.w,440);
        await page.locator('#show-password').click();assert.equal(await page.locator('#owner-password').getAttribute('type'),'text');
        await page.locator('#show-password').click();assert.equal(await page.locator('#owner-password').getAttribute('type'),'password');
      }
    }
    if(phase!=='before'){
      const secret=JSON.parse(fs.readFileSync(path.join(folder,'trial.json'))).password;
      let submits=0;
      page.on('request',r=>{if(r.url()===origin+'/login')submits++;});
      await page.locator('#owner-password').fill(secret);
      await page.locator('#unlock button[type="submit"]').dblclick();
      await page.waitForURL(origin+'/static/home.html');
      assert.equal(submits,1);
      results.push({doubleClickLoginRequests:submits,landed:new URL(page.url()).pathname});
      await page.context().storageState({path:path.join(folder,'session.json')});
    }
    assert.deepEqual(external,[]);
  } finally {fs.writeFileSync(path.join(dir,phase+'.json'),JSON.stringify({results,external},null,2)+'\n');await browser.close()}
}
check(...process.argv.slice(2)).catch(e=>{console.error(e);process.exitCode=1});
