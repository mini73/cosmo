const fs=require('node:fs');
const assert=require('node:assert/strict');
const {openTrial}=require('./browser.cjs');
async function run(folder,output){
  const {browser,page,context,origin,fixtures,external}=await openTrial(folder);
  const id=fixtures.proposals[fixtures.version];
  const endpoint='/api/v1/planner';
  try{
    const other=await context.newPage();
    await other.goto(origin+'/static/brief.html');
    async function action(name){
      return other.evaluate(async({id,endpoint,name})=>{
        const {api}=await import('/static/local-api.mjs');
        const p=(await api(endpoint)).proposals.find(row=>row.id===id);
        await api(endpoint+'/proposals/'+id+'/'+name,{revision:p.revision});
        return p.revision;
      },{id,endpoint,name});
    }
    await page.goto(origin+'/static/brief.html?view=pending&source='+fixtures.version);
    const card=page.locator('#proposals [data-proposal="'+id+'"]');
    await card.locator('[data-review]').click();
    const year=card.locator('input[type=number]').first();
    await year.fill('2028');
    const first=await action('hold');
    await action('revisit');
    // The form still owns the original revision until an explicit reload.
    await card.locator('[type=submit]').click();
    const latest=card.getByRole('button',{name:'최신 제안 열기'});
    await latest.waitFor();assert.equal(await year.inputValue(),'2028');
    await latest.click();await page.waitForFunction(()=>document.querySelector('#editor[open] input[type=number]')?.disabled===false);
    await year.fill('2029');assert.ok(await card.locator('[type=submit]').isEnabled());
    await action('hold');
    await page.evaluate(()=>dispatchEvent(new Event('focus')));
    await page.waitForFunction(()=>document.querySelector('#editor [role=alert]')?.textContent.includes('보류'));
    assert.equal(await year.inputValue(),'2029');assert.ok(await card.locator('[type=submit]').isDisabled());
    assert.match(await card.locator(':scope > strong').innerText(),/보류/);
    await card.getByRole('button',{name:'취소',exact:true}).click();await card.waitFor({state:'detached'});
    await action('revisit');
    assert.equal(external.length,0);
    fs.writeFileSync(output,JSON.stringify({proposal:id,initialRevision:first,latestReopened:true,unsavedYearAfterHold:'2029',heldDraftCannotSubmit:true,external:0},null,2)+'\n');
    console.log('PASS stale form, explicit new revision, concurrent hold keeps draft with current state');
  }finally{await browser.close();}
}
run(process.argv[2],process.argv[3]).catch(error=>{console.error(error);process.exitCode=1;});
