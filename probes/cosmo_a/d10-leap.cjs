const fs=require('node:fs');
const assert=require('node:assert/strict');
const {openTrial}=require('./browser.cjs');
async function run(folder,output){
  const {browser,page,context,origin,fixtures,external}=await openTrial(folder);
  try{
    await page.goto(origin+'/');await page.locator('#planner-permit').check();
    const response=page.waitForResponse(r=>r.request().method()==='POST' && r.url().includes('/files/'));
    await page.locator('#files').setInputFiles({name:'Cosmo leap year.txt',mimeType:'text/plain',
      buffer:Buffer.from('윤년 확인 과제\n제출 마감 2월 29일\n- 원문 확인')});
    const stored=await response;assert.ok(stored.ok());const {version}=await stored.json();
    await page.waitForFunction(async v=>(await (await fetch('/api/v1/planner')).json()).proposals.some(p=>p.version===v),version);
    async function open(v){
      await page.goto(origin+'/static/brief.html?view=pending&source='+v);
      await page.locator('#proposals [data-review]').first().click();
      return page.locator('#editor[open]');
    }
    let editor=await open(version);
    const year=editor.locator('input[type=number]'),day=editor.locator('input[type=date]'),submit=editor.locator('[type=submit]');
    await year.fill('2027');assert.equal(await day.inputValue(),'');assert.ok(await submit.isDisabled());
    await year.fill('2028');assert.equal(await day.inputValue(),'2028-02-29');assert.ok(await submit.isEnabled());
    await editor.getByRole('button',{name:'취소',exact:true}).click();
    editor=await open(fixtures.undated);
    assert.equal(await editor.locator('input[type=number]').count(),0);assert.equal(await editor.locator('input[type=date]').inputValue(),'');
    assert.ok(await editor.locator('[type=submit]').isEnabled());
    fs.writeFileSync(output,JSON.stringify({leapSource:version,invalid2027Disabled:true,acceptedDate:'2028-02-29',undatedNeedsYear:false,undatedCanSubmit:true,external:external.length},null,2)+'\n');
    assert.equal(external.length,0);console.log('PASS actual 2/29 and genuinely undated proposals');
  }finally{await browser.close();}
}
run(process.argv[2],process.argv[3]).catch(e=>{console.error(e);process.exitCode=1;});
