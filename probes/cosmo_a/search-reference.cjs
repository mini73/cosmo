const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { pathToFileURL } = require('node:url');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

async function run(source) {
  const digest = createHash('sha256').update(fs.readFileSync(source)).digest('hex');
  assert.equal(digest, '2556ebb9fc815ad936cde8f5ede31c89bc23ca0f317e11fbc52815eb01d268a3');
  const output = path.join(__dirname, 'evidence/reference/search');
  fs.mkdirSync(output, { recursive: true });
  const browser = await chromium.launch({ channel: 'chrome', args: ['--disable-background-networking'] });
  try {
    const context = await browser.newContext({ viewport: { width: 1550, height: 1100 }, deviceScaleFactor: 1,
      locale: 'ko-KR', offline: true, serviceWorkers: 'block' });
    const blockedUrls = [], finishedUrls = [];
    context.on("requestfinished", request => { if (/^https?:/.test(request.url())) finishedUrls.push(request.url()); });
    await context.route(/^https?:\/\//, route => { blockedUrls.push(new URL(route.request().url()).hostname); return route.abort(); });
    const page = await context.newPage();
    await page.goto(pathToFileURL(source).href);
    const board = page.locator('.board iframe[title^="④"]');
    await board.scrollIntoViewIfNeeded();
    const frame = await (await board.elementHandle()).contentFrame();
    const find = frame.getByRole('button', { name: '검색', exact: true });
    await find.waitFor();
    await frame.evaluate(() => document.fonts.ready);
    await frame.evaluate(() => Promise.allSettled(document.getAnimations()
      .filter(a => Number.isFinite(a.effect.getComputedTiming().endTime)).map(a => a.finished)));
    const states = {};
    async function capture(key) {
      states[key] = await frame.evaluate(() => {
        const ol = document.querySelector('ol[aria-busy]');
        return { filter: document.querySelector('#fmtBtn').textContent.trim(), heading: ol.parentElement.querySelector('h2').innerText.trim(),
          busy: ol.getAttribute('aria-busy'), results: ol.querySelectorAll('li[aria-hidden="false"]').length,
          preview: document.querySelector('aside p').innerText.trim(), alert: document.querySelector('[role="alert"]')?.innerText || '' };
      });
      await board.screenshot({ path: path.join(output, key + '-1440.png') });
    }
    async function choose(format) {
      await frame.locator('#fmtBtn').click();
      await frame.getByRole('option', { name: format, exact: true }).click();
    }
    await capture('base');
    assert.equal(await frame.locator('#q').inputValue(), 'WPA2');
    assert.ok(await frame.locator('#q').getAttribute('readonly') !== null);
    await frame.evaluate(() => {
      window.referenceBusyChanges = [];
      const ol = document.querySelector('ol[aria-busy]');
      new MutationObserver(() => window.referenceBusyChanges.push(ol.getAttribute('aria-busy')))
        .observe(ol, { attributes: true, attributeFilter: ['aria-busy'] });
    });
    await find.click();
    // The confirmable board behavior is limited to this observation window.
    await frame.evaluate(() => new Promise(resolve => setTimeout(resolve, 2200)));
    const searchButton = await frame.evaluate(() => ({ busyChanges: [...window.referenceBusyChanges],
      query: document.querySelector('#q').value, heading: document.querySelector('main section h2').innerText.trim() }));
    assert.deepEqual(searchButton.busyChanges, []);
    await frame.getByRole('button', { name: '응답 길게' }).click();
    await choose('전체 형식');
    await frame.locator('ol[aria-busy="true"]').waitFor();
    await capture('pending');
    await frame.locator('ol[aria-busy="false"]').waitFor();
    await capture('success');
    await frame.getByRole('button', { name: '다음 요청 실패 끔' }).click();
    await choose('이미지');
    await frame.getByRole('alert').filter({ hasText: '검색하지 못했습니다' }).waitFor();
    await capture('failure');
    await choose('이미지');
    await frame.locator('ol[aria-busy="true"]').waitFor();
    await frame.locator('ol[aria-busy="false"]').waitFor();
    await frame.getByText('선택한 결과가 없습니다.', { exact: false }).waitFor();
    await frame.evaluate(() => Promise.allSettled(document.getAnimations()
      .filter(a => Number.isFinite(a.effect.getComputedTiming().endTime)).map(a => a.finished)));
    await capture('empty');
    assert.equal(states.pending.results, 4);
    assert.equal(states.success.results, 4);
    assert.equal(states.failure.results, 4);
    assert.equal(states.empty.results, 0);
    // Change only the viewport, keeping the original wrapper and iframe dimensions intact.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.reload();
    await board.waitFor({ state: 'attached' });
    await board.evaluate(el => {
      scrollTo({ left: 0, top: el.getBoundingClientRect().top + scrollY, behavior: 'instant' });
    });
    const mobileFrame = await (await board.elementHandle()).contentFrame();
    await mobileFrame.getByRole('button', { name: '검색', exact: true }).waitFor();
    await mobileFrame.evaluate(() => document.fonts.ready);
    await mobileFrame.evaluate(() => Promise.allSettled(document.getAnimations()
      .filter(a => Number.isFinite(a.effect.getComputedTiming().endTime)).map(a => a.finished)));
    const mobile = await board.evaluate(el => ({ outerViewport: innerWidth, documentWidth: document.documentElement.scrollWidth,
      iframeWidth: getComputedStyle(el).width, iframeHeight: getComputedStyle(el).height, iframeLeft: el.getBoundingClientRect().left,
      boardWidth: getComputedStyle(el.closest('.board')).width }));
    Object.assign(mobile, await mobileFrame.evaluate(() => ({ innerViewport: innerWidth, navWidth: document.querySelector('nav').offsetWidth,
      mainWidth: document.querySelector('main').offsetWidth, resultsX: document.querySelector('ol').getBoundingClientRect().left,
      previewX: document.querySelector('aside').getBoundingClientRect().left })));
    assert.equal(mobile.outerViewport, 390);
    assert.equal(mobile.innerViewport, 1440);
    await page.screenshot({ path: path.join(output, 'original-wrapper-390.png') });
    const report = { source: path.basename(source).normalize('NFC'), sha256: digest, chrome: browser.version(),
      blockedExternalRequests: Object.fromEntries([...new Set(blockedUrls)].map(host => [host, blockedUrls.filter(h => h === host).length])),
      completedExternalRequests: finishedUrls.length, searchButton: { ...searchButton, observationMs: 2200, readOnly: true },
      states, simulatedResponsePreset: '응답 길게', mobile };
    assert.deepEqual(finishedUrls, []);
    fs.writeFileSync(path.join(output, 'observations.json'), JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify(report));
  } finally { await browser.close(); }
}
const source = process.argv[2];
if (!source) throw Error('Pass the local approved V5 HTML file.');
run(source).catch(error => { console.error(error); process.exitCode = 1; });
