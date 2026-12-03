const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { openTrial, waitForVisibleFrame } = require('./browser.cjs');

async function run(folder) {
  const { page, browser, fixtures, origin, external } = await openTrial(folder);
  const out = process.argv[3] || path.join(__dirname, 'evidence/d06/views');
  fs.mkdirSync(out, { recursive:true });
  const result = [];
  const source = '/api/v1/extractions/' + fixtures.version + '/';
  const address = origin + '/static/evidence.html?version=' + fixtures.version + '&generation=';
  async function capture(width,state) {
    await waitForVisibleFrame(page);
    const row = await page.evaluate(() => {
      const box = el => { const r = el.getBoundingClientRect(); return {x:r.x,y:r.y,width:r.width,height:r.height}; };
      const sheet = document.querySelector('.paper');
      const block = document.querySelector('#blocks [aria-current="location"]');
      return {
        horizontalOverflow:document.documentElement.scrollWidth-innerWidth,
        title:document.querySelector('h1').textContent, sheet:box(sheet),
        color:getComputedStyle(sheet).backgroundColor,
        status:document.querySelector('#limits').textContent,
        blocks:document.querySelectorAll('#blocks li').length, marked:block?.id || null
      };
    });
    assert.equal(row.horizontalOverflow,0);
    await page.screenshot({path:path.join(out,state+'-'+width+'.png')});
    result.push({width,state,...row});
    return row;
  }
  try {
    for (const width of [1440,390]) {
      await page.setViewportSize({width,height:width===1440?980:844});
      await page.emulateMedia({reducedMotion:width===390?'reduce':'no-preference'});
      const ready = page.waitForResponse(r=>new URL(r.url()).pathname===source+fixtures.generation);
      await page.goto(address+fixtures.generation);
      assert.equal((await ready).status(),200);
      await page.locator('#blocks li').first().waitFor();
      assert.equal((await capture(width,'base')).marked,null);
      const pattern = '**'+source+fixtures.generation;
      let started, release;
      const received=new Promise(resolve=>{started=resolve;});
      const gate=new Promise(resolve=>{release=resolve;});
      await page.route(pattern, async route=>{
        const real=await route.fetch();
        started(real.status());
        await gate;
        await route.fulfill({response:real});
      },{times:1});
      await page.goto(address+fixtures.generation+'#block-'+fixtures.block,{waitUntil:'domcontentloaded'});
      // A fragment change alone reuses the same document. Reload to observe the server request.
      await page.reload({waitUntil:'domcontentloaded'});
      assert.equal(await received,200);
      let pending;
      try {pending=await capture(width,'pending');} finally {release();}
      assert.match(pending.status,/불러오|조회 중|읽는 중|확인 중/);
      assert.equal(pending.blocks,0);
      await page.locator('#blocks [aria-current="location"]').waitFor();
      const loaded=await capture(width,'success');
      assert.equal(loaded.marked,'block-'+fixtures.block);
      assert.equal(loaded.title,'원문 위치');
      const missingGeneration=2147483600;
      const missing=page.waitForResponse(r=>new URL(r.url()).pathname===source+missingGeneration);
      await page.goto(address+missingGeneration+'#block-1');
      assert.equal((await missing).status(),404);
      await page.waitForFunction(()=>/보관|없습니다|찾을 수|실패|열 수/.test(document.querySelector('#limits').textContent));
      const error=await capture(width,'failure');
      assert.equal(error.marked,null);
      assert.equal(error.blocks,0);
    }
    assert.deepEqual(external,[]);
    fs.writeFileSync(path.join(out,'states.json'),JSON.stringify({result,external,successStatus:200,failureStatus:404},null,2)+'\n');
    console.log('PASS evidence base, delayed actual response, selected block and missing generation in both viewports');
  } finally {await browser.close();}
}
run(process.argv[2]).catch(error=>{console.error(error);process.exitCode=1;});
