const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');

const folder = process.argv[2];
const output = process.argv[3] || path.join(__dirname, 'evidence/d02');
const read = file => JSON.parse(fs.readFileSync(path.join(folder, file)));
const { origin, port, project } = read('trial.json');
assert.match(project, /^cosmo-a-[0-9a-f]{16}$/);
assert.ok(port > 1024 && port !== 8765 && origin === 'http://127.0.0.1:' + port);
const name = '복합환경-장기분광관측-DeepSpaceSpectrometryInternationalCalibrationSeriesReproducibilityReport-관측결과-오차분석-검토기록.txt';
const viewport = () => ({ width: innerWidth, height: innerHeight, dpr: devicePixelRatio,
  overflow: Math.max(0, document.documentElement.scrollWidth - innerWidth) });

async function run() {
  fs.mkdirSync(output, { recursive: true });
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'cosmo-d02-zoom-'));
  const context = await chromium.launchPersistentContext(profile, { channel: 'chrome', viewport: null, headless: true,
    args: ['--disable-background-networking', '--window-size=1440,980'] });
  try {
    await context.addCookies(read('session.json').cookies);
    const page = await context.newPage();
    const remote = [], fontRequests = [];
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) { remote.push({ origin: url.origin, type: route.request().resourceType() }); return route.abort(); }
      if (route.request().resourceType() === 'font') fontRequests.push(url.pathname);
      return route.continue();
    });
    await page.goto(origin);
    await page.locator('#collection').waitFor();
    const stored = page.waitForResponse(r => r.url().includes('/files/') && r.request().method() === 'POST');
    await page.locator('#files').setInputFiles({ name, mimeType: 'text/plain', buffer: Buffer.from('혼합문자 시험 자료. D02 offline font zoom document.') });
    assert.ok((await stored).ok());
    const cdp = await context.newCDPSession(page);
    await cdp.send('DOM.enable'); await cdp.send('CSS.enable');
    const { windowId } = await cdp.send('Browser.getWindowForTarget');
    await cdp.send('Browser.setWindowBounds', { windowId, bounds: { width: 1440, height: 980 } });
    const normal = await page.evaluate(viewport);
    const settings = await context.newPage();
    await settings.goto('chrome://settings/appearance');
    await settings.evaluate(() => new Promise(resolve => chrome.settingsPrivate.setDefaultZoom(2, resolve)));
    await settings.close(); await page.bringToFront();
    await page.waitForFunction(base => devicePixelRatio / base.dpr >= 1.99 && innerWidth < base.width * .51, normal);
    await page.goto(origin + '/static/search.html');
    await page.locator('#q').fill('복합환경');
    await page.locator('#find button[type=submit]').click();
    const row = page.locator('#exact button').filter({ hasText: name });
    await row.waitFor();
    await row.scrollIntoViewIfNeeded();
    await page.evaluate(() => document.fonts.ready);
    // Native page zoom changes CSS pixels. Capture the full Chrome surface without a CSS-pixel clip.
    async function screenshot(filename) {
      const shot = await cdp.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
      fs.writeFileSync(path.join(output, filename), Buffer.from(shot.data, 'base64'));
    }
    const fontsAt = async selector => {
      const { root } = await cdp.send('DOM.getDocument');
      const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector });
      return (await cdp.send('CSS.getPlatformFontsForNode', { nodeId })).fonts;
    };
    async function measure(locator, selector) {
      await locator.scrollIntoViewIfNeeded();
      const text = await locator.evaluate(element => {
        const range = new Range(); range.selectNodeContents(element);
        const box = element.getBoundingClientRect(); const lines = [...range.getClientRects()];
        const style = getComputedStyle(element);
        return { name: element.textContent, computedFamily: style.fontFamily, fontSize: style.fontSize,
          lineCount: new Set(lines.map(line => Math.round(line.y))).size,
          textOutsideViewport: lines.some(line => line.right > innerWidth + 1 || line.left < -1),
          textOutsideBox: lines.some(line => line.right > box.right + 1 || line.left < box.left - 1) };
      });
      return { ...await page.evaluate(viewport), ...text, fonts: await fontsAt(selector) };
    }
    const search = await measure(row, '#exact button');
    await screenshot('zoom-200-search.png');
    await row.click();
    const title = page.locator('#preview #title');
    assert.equal(await title.textContent(), name);
    const preview = await measure(title, '#preview #title');
    await screenshot('zoom-200-preview.png');
    const notoInstalled = await page.evaluate(async () => {
      try { await new FontFace('ProbeNoto', 'local("Noto Sans KR")').load(); return true; }
      catch { return false; }
    });
    const report = { project, platform: process.platform, nativeZoom: 2, normal, search, preview,
      localNotoSansKRFound: notoInstalled, requestedFonts: [...new Set(fontRequests)], externalRequests: remote };
    fs.writeFileSync(path.join(output, 'zoom-200.json'), JSON.stringify(report, null, 2) + '\n');
    assert.deepEqual(remote, []);
    for (const scene of [search, preview]) {
      assert.equal(scene.overflow, 0, 'Document horizontal overflow');
      assert.equal(scene.textOutsideBox, false, 'Filename exceeds its container');
      assert.equal(scene.textOutsideViewport, false, 'Filename exceeds viewport');
      assert.ok(scene.lineCount >= 2 && scene.fonts.some(font => font.glyphCount > 0));
    }
    console.log(JSON.stringify(report));
  } finally { await context.close(); fs.rmSync(profile, { recursive: true, force: true }); }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
