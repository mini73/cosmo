const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const folder = process.argv[2];
const { project, port, origin, password } = JSON.parse(fs.readFileSync(path.join(folder, 'trial.json')));
assert.match(project, /^cosmo-a-[0-9a-f]{16}$/);
assert.ok(port > 1024 && port !== 8765 && origin === 'http://127.0.0.1:' + port);

async function run() {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 980 } });
    const outside = [];
    await context.route('**/*', route => {
      if (new URL(route.request().url()).origin === origin) return route.continue();
      outside.push(new URL(route.request().url()).hostname);
      return route.abort();
    });
    const page = await context.newPage();
    const fires = [];
    page.on('response', r => {
      if (['/setup', '/login'].includes(new URL(r.url()).pathname)) fires.push([new URL(r.url()).pathname, r.status()]);
    });
    await page.goto(origin);
    await page.locator('#registration summary').click();
    await page.locator('[name=code]').fill(fs.readFileSync(path.join(folder, 'setup-code'), 'utf8'));
    await page.locator('#setup [name=password]').fill(password);
    await page.locator('#confirm-password').fill(password);
    await page.locator('#setup button').click();
    await page.locator('#auth-status').filter({ hasText: '등록했습니다' }).waitFor();
    await page.locator('#owner-password').fill(password);
    await page.locator('#unlock button[type=submit]').click();
    await page.locator('#collection:visible, .home .tools a[href="/"]:visible').first().waitFor();
    if (!await page.locator('#collection').isVisible()) await page.locator('.home .tools a[href="/"]').click();
    await page.locator('#collection').waitFor();
    assert.deepEqual(fires, [['/setup', 200], ['/login', 200]]);
    await page.locator('#planner-permit').check();
    async function upload(name, body) {
      const stored = page.waitForResponse(r => r.url().includes('/files/') && r.request().method() === 'POST');
      await page.locator('#files').setInputFiles({ name, mimeType: 'text/plain', buffer: Buffer.from(body) });
      const response = await stored;
      assert.ok(response.ok());
      const { version } = await response.json();
      await page.locator('#collected a').filter({ hasText: name }).waitFor();
      return version;
    }
    const old = await upload('Cosmo-A-previous.txt', '관측 기록 이전본\nCOSMODELTA-V1');
    await page.locator('#previous').selectOption(old);
    const body = '관측 실습 과제\nCOSMODELTA fixture only — 분광 관측 데이터\n제출 마감 12월 4일\n- 원문 근거 확인';
    const version = await upload('Cosmo-A-current.txt', body);
    await page.locator('#previous').selectOption('');
    const undated = await upload('Cosmo-A-undated.txt', '날짜 미정 과제\n마감 미기재\n- 지문 읽기');
    const dated = await upload('Cosmo-A-dated.txt', '연도 명시 과제\n제출 마감 2026-12-05');
    if (!await page.locator('#url-panel').evaluate(el=>el.open)) await page.locator('#url-panel summary').click();
    await page.locator('#public-url').fill('https://cosmo.example/synthetic');
    await page.locator('#url-form button').click();
    const copy = page.locator('#collected a').filter({ hasText: '저장 당시 사본' });
    await copy.waitFor();
    const copyPath = await copy.getAttribute('href');
    const deadline = Date.now() + 60000;
    let proposals;
    while (Date.now() < deadline) {
      const reply = await context.request.get(origin + '/api/v1/planner');
      assert.equal(reply.status(), 200);
      ({ proposals } = await reply.json());
      if ([version, undated, dated].every(id => proposals.some(p => p.version === id))) break;
      await new Promise(resolve => setTimeout(resolve, 200));
    }
    assert.ok([version, undated, dated].every(id => proposals.some(p => p.version === id)), 'Parser discovery did not finish');
    await page.goto(origin + '/static/search.html');
    await page.locator('#q').fill('COSMODELTA');
    const searched = page.waitForResponse(r => new URL(r.url()).pathname === '/api/v1/search' && new URL(r.url()).searchParams.get('q') === 'COSMODELTA');
    await page.locator('#find button[type=submit]').click();
    const response = await searched;
    assert.equal(response.status(), 200);
    const payload = await response.json();
    const result = payload.results.find(r => r.original_version === version);
    assert.ok(result && result.extraction_generation === 1, JSON.stringify({ version, query: response.url(), payload }));
    await page.locator('#exact button').filter({ hasText: 'Cosmo-A-current.txt' }).click();
    assert.match(await page.locator('#result-meta').innerText(), new RegExp(version));
    assert.deepEqual(outside, []);
    await context.storageState({ path: path.join(folder, 'session.json') });
    const fixture = { query: 'COSMODELTA', document: result.document, version, generation: 1, block: result.block,
      old, undated, dated, copyPath, proposals: Object.fromEntries(proposals.map(p => [p.version, p.id])),
      sha256: createHash('sha256').update(body).digest('hex'), statuses: fires, search_status: response.status(),
      external_browser_requests: outside.length, chrome: browser.version() };
    fs.writeFileSync(path.join(folder, 'fixtures.json'), JSON.stringify(fixture, null, 2), { mode: 0o600 });
  } finally {
    await browser.close();
  }
}
run().catch(e => { console.error(e); process.exitCode = 1; });
