const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { openTrial } = require('./browser.cjs');
const out = path.join(__dirname, 'evidence/d05');
fs.mkdirSync(out, { recursive: true });

function latch() {
  let release;
  const promise = new Promise(resolve => { release = resolve; });
  return { promise, release };
}
const target = '/static/search.html';
async function query(page, q) {
  await page.locator('#q').fill(q);
  await page.locator('#q').press('Enter');
}
async function trip(page, origin, width, duplicate) {
  await page.goto('about:blank');
  await page.goto(origin + target);
  const group = '#similar';
  const responsePattern = '**/api/v1/search?*';
  async function includeDuplicate(route) {
    const response = await route.fetch();
    const data = await response.json();
    if (data.query === 'classroom lecture' && data.results.length) data.similar.push(data.results[0]);
    await route.fulfill({ response, json: data });
  }
  if (duplicate) await page.route(responsePattern, includeDuplicate);
  try {
    await query(page, 'classroom lecture');
    await page.locator('#period').selectOption('7');
    await page.waitForFunction(() => document.querySelector('#similar li') && document.querySelector('#message').textContent.includes('~'));
    await page.locator('#related summary').click();
    const row = page.locator(group + ' button').last();
    assert.ok(await page.locator(group + ' button').count() > 3);
    await row.scrollIntoViewIfNeeded();
    await row.focus();
    const previous = await page.evaluate(() => ({
      y: scrollY, key: document.activeElement.dataset.key, start: document.querySelector('[name=start]').value,
      end: document.querySelector('[name=end]').value
    }));
    await row.press('Enter');
    const open = page.locator('#open');
    const dest = new URL(await open.getAttribute('href'), origin);
    await open.click();
    await page.locator(dest.hash).waitFor();
    assert.equal(new URL(page.url()).search, dest.search);
    if (duplicate) await page.goBack(); else await page.locator('#back-search').click();
    await page.waitForURL(origin + target);
    await page.waitForFunction(key => document.querySelector('#similar [aria-pressed=true]')?.dataset.key === key, previous.key);
    await page.waitForFunction(key => document.activeElement?.dataset.key === key, previous.key, { timeout: 2500 });
    const returned = await page.evaluate(() => ({
      y: scrollY, key: document.activeElement.dataset.key, start: document.querySelector('[name=start]').value,
      end: document.querySelector('[name=end]').value
    }));
    assert.equal(returned.start, previous.start); assert.equal(returned.end, previous.end);
    assert.equal(await page.locator('#period').inputValue(), '7');
    assert.equal(await page.locator('#q').inputValue(), 'classroom lecture');
    assert.ok(Math.abs(previous.y-returned.y) <= 1, JSON.stringify({ previous, returned }));
    assert.equal(await page.locator('#exact [aria-pressed=true]').count(), 0);
    return { width, duplicateGroupInjected: duplicate, query: 'classroom lecture', destination: dest.pathname+dest.search+dest.hash, previous, returned };
  } finally { if (duplicate) await page.unroute(responsePattern, includeDuplicate); }
}

async function order(page, origin) {
  await page.goto('about:blank');
  await page.goto(origin + target);
  const received = latch(), release = latch(), sent = latch();
  const pattern = '**/api/v1/search?*';
  const name = 'classroom lecture';
  await page.route(pattern, async route => {
    if (new URL(route.request().url()).searchParams.get('q') !== name) return route.continue();
    const real = await route.fetch();
    received.release(); await release.promise;
    await route.fulfill({response: real}); sent.release();
  });
  await query(page,name); await received.promise;
  await query(page,'COSMODELTA');
  await page.locator('#exact button').filter({hasText:'Cosmo-A-current.txt'}).first().waitFor();
  release.release(); await sent.promise;
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  const latest=await page.locator('#exact').innerText();
  assert.match(latest,/Cosmo-A-current/);
  assert.doesNotMatch(latest,/D04-original/);
  await page.unroute(pattern);
  const failed=latch(), resume=latch();
  await page.route(pattern,async route=>{failed.release(); await resume.promise; await route.fulfill({status:503,json:{error:'합성 조회 실패'}});},{times:1});
  await query(page,'D04-original'); await failed.promise;
  const previous = await page.locator('#exact').innerText();
  const inertPending=await page.locator('#exact').evaluate(e=>e.closest('[inert]')!==null || [...e.querySelectorAll('button')].every(b=>b.disabled));
  resume.release();
  await page.locator('#retry-search').waitFor();
  assert.match(previous,/Cosmo-A-current/); assert.ok(inertPending);
  assert.match(await page.locator('#message').innerText(),/이전/);
  assert.match(await page.locator('#exact').innerText(),/Cosmo-A-current/);
  await page.locator('#retry-search').click();
  await page.locator('#exact button').filter({hasText:'D04-original'}).waitFor();
  return { realResponsesDelivered: ['COSMODELTA',name], latestQueryShown: 'COSMODELTA', oldRowsDuringPending: true, failureMarkedPrevious: true, retry:'D04-original' };
}

(async()=>{
 const folder=process.argv[2], {browser,page,origin,external}=await openTrial(folder);
 const report={project:JSON.parse(fs.readFileSync(path.join(folder,'trial.json'))).project,trips:[]};
 try {
   for (const width of [1440,390]) {
     await page.setViewportSize({width,height:width===1440?980:844});
     for (const duplicate of [false,true]) report.trips.push(await trip(page,origin,width,duplicate));
   }
   report.order=await order(page,origin);assert.deepEqual(external,[]);
   report.external=external;
   const destination=process.argv[3] || path.join(out,'search-return.json');
   fs.writeFileSync(destination,JSON.stringify(report,null,2)+'\n');
   console.log('PASS 4 exact row, scroll, date and focus round trips, reversed responses, retained previous results and retry');
 } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
