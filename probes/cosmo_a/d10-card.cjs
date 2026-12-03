const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {openTrial,waitForVisibleFrame} = require('./browser.cjs');
async function check(folder, prefix) {
  const {browser,context,page,origin,fixtures,external} = await openTrial(folder);
  try {
    const proposal = fixtures.proposals[fixtures.version];
    await page.goto(origin+'/static/brief.html?view=pending&source='+fixtures.version);
    const card = page.locator('#proposals [data-proposal="'+proposal+'"]');
    const toggle = card.locator('[data-review]');
    await toggle.click();
    const year = page.locator('#editor input[type=number]').first();
    await year.waitFor();
    await waitForVisibleFrame(page);
    const result = {sameCard:await year.evaluate((e,id)=>e.closest('[data-proposal]')?.dataset.proposal===id,proposal),
      modal:await year.evaluate(e=>!!e.closest(':modal')), chatHeight:await page.locator('.lens-chat').evaluate(e=>e.getBoundingClientRect().height)};
    await page.screenshot({path:prefix+'.png'});
    fs.writeFileSync(prefix+'.json',JSON.stringify(result,null,2)+'\n');
    assert.equal(result.sameCard,true);assert.equal(result.modal,false);
    assert.equal(await toggle.getAttribute('aria-expanded'),'true');
    const submit=card.locator('[type=submit]');
    assert.ok(await submit.isDisabled());
    await year.fill('20');assert.ok(await submit.isDisabled());
    await year.fill('2028');assert.ok(await submit.isEnabled());
    const date=await card.getByLabel('확정 날짜',{exact:true}).inputValue();
    assert.ok(date.startsWith('2028-'));
    await toggle.click();assert.equal(await toggle.getAttribute('aria-expanded'),'false');
    await toggle.click();assert.equal(await year.inputValue(),'');
    assert.equal(external.length,0);
    Object.assign(result,{yearValidation:true,explicitCloseClearsDraft:true,external:external.length});
    fs.writeFileSync(prefix+'.json',JSON.stringify(result,null,2)+'\n');
    console.log('PASS inline year and expansion, validation and explicit close');
  } finally {await browser.close();}
}
check(process.argv[2],path.resolve(process.argv[3])).catch(e=>{console.error(e);process.exitCode=1;});
