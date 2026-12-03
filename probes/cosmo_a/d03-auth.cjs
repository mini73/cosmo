const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { openTrial } = require('./browser.cjs');

const folder = process.argv[2];
const before = process.argv[3] === 'before';
const output = process.argv[4] || path.join(__dirname, 'evidence/d03');
fs.mkdirSync(output,{recursive:true});
const password = JSON.parse(fs.readFileSync(path.join(folder, 'trial.json'))).password;
const report = { logins: [], qualifiedFrames: [], uploads: [], failures: [], external: [] };

function persistSession(context) {
  const target = path.join(folder, 'session.json');
  return context.storageState({ path: target + '.new' }).then(() => {
    fs.chmodSync(target + '.new', 0o600);
    fs.renameSync(target + '.new', target);
  });
}
async function run() {
  const { browser, context, page, origin, external } = await openTrial(folder, { storageState: undefined });
  context.setDefaultTimeout(8500);
  await context.addInitScript(() => {
    function sample() {
      const c = document.querySelector('#collection');
      const h = document.querySelector('#overview');
      const view = c?.checkVisibility() ? 'collection' : h?.checkVisibility() ? 'home' : '';
      if (view && sessionStorage.getItem('d03-watch') === '1') {
        const history = JSON.parse(sessionStorage.getItem('d03-views') || '[]');
        if (!history.includes(view)) { history.push(view); sessionStorage.setItem('d03-views', JSON.stringify(history)); }
      }
      requestAnimationFrame(sample);
    }
    requestAnimationFrame(sample);
  });
  async function login(width, wrong) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 980 });
    await page.goto(origin);
    await page.locator('#unlock:visible').waitFor();
    await page.evaluate(() => { sessionStorage.setItem('d03-watch', '1'); sessionStorage.removeItem('d03-views'); });
    async function submit(synthetic) {
      await page.locator('#owner-password').fill(synthetic);
      const responded = page.waitForResponse(r => new URL(r.url()).pathname === '/login');
      await page.locator('#unlock button[type=submit]').click();
      return (await responded).status();
    }
    if (wrong) {
      const status = await submit('wrong-synthetic-d03');
      assert.equal(status, 403);
      await page.locator('#auth-status').filter({ hasText: '인증 실패' }).waitFor();
      assert.equal(await page.locator('#collection').isVisible(), false);
      report.logins.push({ width, outcome: 'wrong password', status });
    }
    assert.equal(await submit(password), 200);
    await persistSession(context);
    await page.locator('#collection:visible, #overview:visible').first().waitFor();
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const route = new URL(page.url()).pathname;
    const seen = await page.evaluate(() => { sessionStorage.removeItem('d03-watch'); return JSON.parse(sessionStorage.getItem('d03-views') || '[]'); });
    report.logins.push({ width, outcome: 'correct password', status: 200, firstProtectedRoute: route, visibleFrames: seen });
    if (before) {
      assert.equal(route, '/'); assert.deepEqual(seen, ['collection']);
      report.failures.push('Correct login displayed the collection instead of the approved home destination');
      return;
    }
    assert.equal(route, '/static/home.html'); assert.deepEqual(seen, ['home']);
    const add = page.locator('main').getByRole('link', { name: '자료 추가', exact: true });
    assert.equal(await add.count(), 1);
    if (width === 390) {
      for (let i = 0; i < 35 && !await add.evaluate(el => el === document.activeElement); i++) await page.keyboard.press('Tab');
      assert.ok(await add.evaluate(el => el === document.activeElement), 'Home add action reachable with Tab');
      await page.keyboard.press('Enter');
    } else {
      await add.click();
    }
    await page.locator('#collection:visible').waitFor();
    assert.equal(new URL(page.url()).pathname, '/');
    for (const n of [1, 2]) {
      const name = `D03-${width}-연속입력-${n}.txt`;
      const response = page.waitForResponse(r => r.url().includes('/files/') && r.request().method() === 'POST');
      await page.locator('#files').setInputFiles({ name, mimeType: 'text/plain', buffer: Buffer.from(name) });
      const result = await response;
      assert.ok(result.ok());
      await page.locator('#collected a').filter({ hasText: name }).first().waitFor();
      assert.equal(new URL(page.url()).pathname, '/');
      report.uploads.push({ width, file: name, status: result.status(), version: (await result.json()).version });
    }
  }
  try {
    await login(1440, true);
    if (before) return;
    console.log('PASS 1440 login and uploads');
    await verifyLocks({ context, page, origin });
    console.log('PASS real lock and stale read');
    await login(390, false);
    assert.deepEqual(external, []);
    await persistSession(context);
  } finally {
    report.external = external;
    fs.mkdirSync(output, { recursive: true });
    fs.writeFileSync(path.join(output, before ? 'auth-before.json' : 'auth.json'), JSON.stringify(report, null, 2) + '\n');
    await browser.close();
  }
}
run().catch(e => { console.error(e); process.exitCode = 1; });

async function verifyLocks({ context, page, origin }) {
  const lens = await context.newPage();
  const home = await context.newPage();
  await lens.goto(origin + '/static/brief.html');
  const review = lens.getByRole('button', { name: '검토', exact: true }).first();
  await review.click();
  await lens.locator('dialog[open]').waitFor();
  await home.goto(origin + '/static/home.html');
  await home.locator('#overview').waitFor();
  await page.bringToFront();
  async function covered(target) {
    await target.waitForFunction(() => document.documentElement.hasAttribute('data-session-covered'));
    const vis = await target.evaluate(() => {
      const painted = el => el?.checkVisibility({ checkVisibilityCSS: true, checkOpacity: true }) || false;
      return { shell: painted(document.querySelector('.shell')), dialog: painted(document.querySelector('dialog[open]:not(#session-veil)')) };
    });
    assert.deepEqual(vis, { shell: false, dialog: false });
    await target.keyboard.press('Tab');
    const reachable = await target.evaluate(() => !!document.activeElement?.closest('.shell, dialog[open]:not(#session-veil)'));
    assert.equal(reachable, false);
    return { ...vis, protectedFocus: reachable };
  }
  for (const failure of ['request-failure', 'HTTP-500']) {
    let releaseLock, sent;
    const awaitingLock = new Promise(r => { sent = r; });
    const hold = new Promise(r => { releaseLock = r; });
    await page.route('**/lock', async r => {
      sent(); await hold;
      if (failure === 'request-failure') await r.abort('failed');
      else await r.fulfill({ status: 500, json: { error: '합성 시험 중 잠금 응답 실패' } });
    });
    await page.locator('#lock').click();
    await awaitingLock;
    const pending = await Promise.all([page, lens, home].map(covered));
    const checked = page.waitForResponse(r => r.url().endsWith('/api/v1/session') && r.status() === 204);
    releaseLock();
    await checked;
    for (const tab of [page, lens, home]) {
      await tab.waitForFunction(() => !document.documentElement.hasAttribute('data-session-covered'));
      await tab.locator('.shell:visible').waitFor();
    }
    await page.unroute('**/lock');
    console.log('PASS', failure, 'three-tab recovery');
    report.qualifiedFrames.push({ failure, pending, revalidation: 204, restoredTabs: 3 });
    if (!await lens.locator('dialog#editor').isVisible()) await review.click();
    await page.bringToFront();
  }
  let finish, ready;
  const stale = new Promise(r => { ready = r; });
  const release = new Promise(r => { finish = r; });
  await home.route('**/api/v1/home/overview', async r => {
    const response = await r.fetch();
    assert.equal(response.status(), 200); ready(); await release;
    await r.fulfill({ response }).catch(() => {});
  });
  await home.bringToFront(); await home.evaluate(() => dispatchEvent(new Event('focus')));
  await stale;
  await page.bringToFront();
  const lock = page.waitForResponse(r => new URL(r.url()).pathname === '/lock');
  await page.locator('#lock').click();
  assert.ok((await lock).ok());
  console.log('Real lock returned, delivering stale read');
  finish();
  await Promise.all([page, lens, home].map(tab => tab.locator('#unlock:visible').waitFor()));
  await home.unrouteAll({ behavior: 'ignoreErrors' });
  console.log('All three tabs returned to the locked form');
  for (const tab of [page, lens, home]) {
    assert.equal(await tab.locator('.shell:visible, dialog:visible').count(), 0);
    assert.doesNotMatch(await tab.locator('body').innerText(), /관측 실습 과제/);
  }
  const after = await context.request.get(origin + '/api/v1/session');
  assert.equal(after.status(), 401);
  await home.bringToFront();
  await home.goto(origin + '/static/home.html');
  await home.locator('#unlock:visible').waitFor();
  assert.equal(await home.locator('.shell:visible, dialog:visible').count(), 0);
  report.qualifiedFrames.push({ realLock: 200, protectedSessionAfterLock: after.status(),
    staleRead: 200, visiblePrivateShellsAfterStaleRead: 0, directHomeReturnsToGate: true });
  await lens.close(); await home.close();
}
