const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {openTrial}=require('./browser.cjs');
const folder=process.argv[2];
const report=path.join(__dirname,'evidence/d09/review-context-order.json');
function gate(){let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};}
async function main(){
  const {browser,page,origin,fixtures,external}=await openTrial(folder);
  try{
    const endpoint='/api/v1/planner/sources/'+fixtures.undated+'/1/review-context', observations=[];
    for(const oldStatus of [200,503]){
      const older=gate(),arrived=gate();let requests=0;
      await page.goto(origin+'/static/search.html');await page.locator('#q').waitFor();
      await page.route('**'+endpoint,async route=>{
        if(++requests!==1)return route.continue();
        const real=await route.fetch();assert.equal(real.status(),200);
        arrived.resolve();await older.promise;
        if(oldStatus===200)return route.fulfill({response:real});
        return route.fulfill({status:503,json:{error:'D09 느린 이전 요청의 오류'}});
      });
      await page.locator('#q').fill('Cosmo-A-undated.txt');await page.locator('#q').press('Enter');
      const button=page.locator('#exact button').filter({hasText:'Cosmo-A-undated.txt'}).first();
      await arrived.promise;await button.press('Enter');
      const panel=page.locator('#preview-proposals');
      const link=panel.locator('a');await link.waitFor();
      const first=await link.getAttribute('href');assert.ok(first.includes(fixtures.undated));
      const released=page.waitForResponse(r=>r.url()===origin+endpoint && r.status()===oldStatus);
      older.resolve();await (await released).finished();
      await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
      assert.equal(requests,2);assert.equal(await link.count(),1);assert.equal(await link.getAttribute('href'),first);
      const text=await panel.innerText();assert.ok(text.includes('승인 대기')&&!text.includes('확인 불가'));
      observations.push({oldResponseReleasedLast:oldStatus,newResponseFirst:200,requests,links:await link.count(),text});
      await page.unroute('**'+endpoint);
    }
    assert.deepEqual(external,[]);
    fs.writeFileSync(report,JSON.stringify({version:fixtures.undated,observations,passed:true},null,2)+'\n');
    console.log('PASS latest same-version source context survives delayed success and failure');
  }finally{await browser.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
