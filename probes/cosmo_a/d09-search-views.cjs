const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { openTrial, waitForVisibleFrame } = require('./browser.cjs');

async function run(folder) {
  const { page, browser, fixtures, origin, external } = await openTrial(folder);
  const out = process.argv[3] || path.join(__dirname, 'evidence/d09/search');
  fs.mkdirSync(out, { recursive: true });
  const states = [], flows = [], pageErrors = [], writes = [];
  page.on('pageerror', e => pageErrors.push(e.message));
  page.on('request', r => { if (r.method() !== 'GET') writes.push([r.method(), new URL(r.url()).pathname]); });
  const search = '**/api/v1/search?*';
  const q = page.getByRole('searchbox', { name:'검색어' });
  const first = page.locator('#exact button').first();
  const retry = page.getByRole('button', { name:'다시 검색', exact:true });
  const layout = page.locator('.search-layout');
  function response(query, format) {
    return page.waitForResponse(r => {
      const u = new URL(r.url());
      return u.pathname === '/api/v1/search' && u.searchParams.get('q') === query && u.searchParams.get('format') === format;
    });
  }
  async function tabTo(locator) {
    for (let i = 0; i <= 36; i++) {
      if (await locator.evaluate(el => el === document.activeElement)) return i;
      await page.keyboard.press('Tab');
    }
    throw Error('Keyboard could not reach ' + locator);
  }
  async function capture(width, state) {
    await waitForVisibleFrame(page);
    const info = await page.evaluate(() => {
      const el = id => document.getElementById(id);
      const buttons = [...el('exact').querySelectorAll('button')];
      const focus = document.activeElement;
      return {
        overflow: document.documentElement.scrollWidth - innerWidth,
        state: document.querySelector('.search-layout').dataset.state, q: el('q').value, format: el('find').elements.format.value,
        notice: el('message').innerText, exactCount: el('exact-count').innerText, similarCount: el('similar-total').innerText,
        keys: buttons.map(b => JSON.parse(b.dataset.key)), disabledExact: buttons.filter(b => b.disabled).length,
        preview: el('preview').checkVisibility(), retry: el('retry-search').checkVisibility(),
        focus: focus.id || focus.name || focus.tagName, focusVisible: focus.matches(':focus-visible'), reduced: matchMedia('(prefers-reduced-motion: reduce)').matches
      };
    });
    assert.equal(info.overflow, 0);
    await page.screenshot({ path:path.join(out, state + '-' + width + '.png') });
    states.push({ width, capture:state, ...info });
    return info;
  }
  try {
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height:width === 1440 ? 980 : 844 });
      await page.emulateMedia({ reducedMotion:width === 390 ? 'reduce' : 'no-preference' });
      await page.goto('about:blank');
      const blank = response('', '');
      await page.goto(origin + '/static/search.html');
      assert.equal((await blank).status(), 200);
      await page.locator('.search-layout[data-state=ready]').waitFor();
      await q.waitFor();
      await page.waitForFunction(() => !document.documentElement.hasAttribute('data-session-covered'));
      const searchTabs = await tabTo(q);
      const base = await capture(width, 'base');
      assert.equal(base.q, ''); assert.equal(base.focus,'q'); assert.match(base.notice,/검색어를 입력/);
      const initial = response(fixtures.query, '');
      await q.fill(fixtures.query);
      await q.press('Enter');
      const prior = await initial;
      assert.equal(prior.status(), 200);
      const match = (await prior.json()).results.find(r => r.source === fixtures.version && r.block === fixtures.block);
      assert.ok(match);
      await first.waitFor();
      assert.equal(await layout.getAttribute('data-state'), 'ready');
      const initialKeys = await page.locator('#exact button').evaluateAll(rows => rows.map(b => JSON.parse(b.dataset.key)));

      let held, release;
      const started = new Promise(resolve => { held = resolve; });
      const gate = new Promise(resolve => { release = resolve; });
      await page.route(search, async route => {
        const genuine = await route.fetch();
        held(genuine.status());
        await gate;
        await route.fulfill({ status:503, json:{ error:'검색 서비스를 잠시 이용할 수 없습니다.' } });
      }, { times:1 });
      const failure = response(fixtures.query, 'txt');
      const format = page.locator('#find input[name=format]');
      await tabTo(format);
      await format.fill('txt');
      await format.press('Enter');
      assert.equal(await started,200);
      let pending;
      try { pending = await capture(width, 'pending'); } finally { release(); }
      assert.equal(pending.state,'pending'); assert.equal(pending.preview,false);
      assert.deepEqual(pending.keys,initialKeys); assert.equal(pending.disabledExact,initialKeys.length);
      assert.match(pending.notice,/이전 결과/); assert.equal((await failure).status(),503);
      await retry.waitFor();
      const retryTabs = await tabTo(retry);
      const broken = await capture(width,'failure');
      assert.equal(broken.state,'error'); assert.equal(broken.focus,'retry-search'); assert.equal(broken.focusVisible,true);
      assert.deepEqual(broken.keys,initialKeys); assert.equal(broken.disabledExact,initialKeys.length);
      assert.equal(broken.preview,false); assert.equal(broken.retry,true);
      const refusedAgain = response(fixtures.query, 'txt');
      await page.route(search, route => route.fulfill({status:503,json:{error:'검색 서비스를 잠시 이용할 수 없습니다.'}}), {times:1});
      await page.keyboard.press('Enter');
      assert.equal((await refusedAgain).status(),503);
      await retry.waitFor();
      await page.waitForFunction(() => document.activeElement.id === 'retry-search');
      const realRetry = response(fixtures.query, 'txt');
      await page.keyboard.press('Enter');
      const resolved = await realRetry;
      assert.equal(resolved.status(),200);
      const matched = (await resolved.json()).results.filter(r => r.source === fixtures.version && r.generation === fixtures.generation && r.block === fixtures.block);
      assert.equal(matched.length,1);
      await page.locator('.search-layout[data-state=ready]').waitFor();
      await page.waitForFunction(() => document.activeElement === document.querySelector('#exact button'));
      const afterRetry = await first.evaluate(el => el === document.activeElement ? '#exact button:first-child' : 'elsewhere');
      const resultTabs = await tabTo(first);
      const success = await capture(width,'success');
      assert.equal(success.disabledExact,0); assert.equal(success.retry,false);
      assert.ok(success.keys.some(parts => parts[2]===fixtures.version && parts[3]===fixtures.generation && parts[4]===fixtures.block));
      assert.equal(success.preview,width===1440);
      await page.keyboard.press('Enter');
      if(width===390) {
        const back = page.getByRole('button',{name:'결과로 돌아가기'});
        assert.equal(await back.evaluate(el=>el===document.activeElement),true);
        await page.keyboard.press('Enter');
        assert.equal(await first.evaluate(el=>el===document.activeElement),true);
      }
      // A person can tab elsewhere while a retry is pending.
      const failOnce = response(fixtures.query,'txt');
      await page.route(search, route => route.fulfill({status:503,json:{error:'검색을 다시 확인해 주세요.'}}), {times:1});
      await q.press('Enter');
      assert.equal((await failOnce).status(),503);
      await retry.waitFor();
      await tabTo(retry);
      let next, finish;
      const arrived = new Promise(resolve => { next=resolve; });
      const waiting = new Promise(resolve => { finish=resolve; });
      await page.route(search,async route => {
        const actual=await route.fetch(); next(actual.status()); await waiting;
        await route.fulfill({response:actual});
      },{times:1});
      const repeated=response(fixtures.query,'txt');
      await page.keyboard.press('Enter');
      assert.equal(await arrived,200);
      let other;
      try {
        await page.keyboard.press('Tab');
        other = await page.evaluate(() => {
          const el = document.activeElement;
          return [el.tagName, el.id, el.textContent.trim().slice(0,45)];
        });
        assert.notEqual(other[0],'BODY');
      } finally { finish(); }
      assert.equal((await repeated).status(),200);
      await page.locator('.search-layout[data-state=ready]').waitFor();
      assert.deepEqual(await page.evaluate(() => {
        const el=document.activeElement;return [el.tagName,el.id,el.textContent.trim().slice(0,45)];
      }),other);
      flows.push({ width, searchTabs, initialStatus:prior.status(), heldBackendStatus:200, failureStatus:503,
        retryTabs,secondFailureStatus:503,secondFailureFocus:'retry-search',retryStatus:resolved.status(),afterRetry,resultTabs,otherFocusPreserved:other,keyboardSelected:true,mobileReturnedToResult:width===390 });
    }
    assert.deepEqual(external,[]);assert.deepEqual(writes,[]);assert.deepEqual(pageErrors,[]);
    fs.writeFileSync(path.join(out,'states.json'),JSON.stringify({chrome:browser.version(),states,flows,external,writes,pageErrors},null,2)+'\n');
    console.log('PASS two widths, genuine local search, retained rows, delayed response, controlled 503, keyboard retry and selection');
  } finally { await browser.close(); }
}
run(process.argv[2]).catch(e=>{console.error(e);process.exitCode=1;});
