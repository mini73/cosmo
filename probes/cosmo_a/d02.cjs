const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { openTrial } = require('./browser.cjs');

async function measure(folder, width, dir) {
  const { browser, page, context, origin, fixtures, external } = await openTrial(folder, {
    viewport: { width, height: width === 1440 ? 980 : 844 }
  });
  try {
    const fonts = [];
    page.on('response', r => { if (r.request().resourceType() === 'font') fonts.push(new URL(r.url()).pathname); });
    await page.goto(origin + '/static/home.html');
    await page.locator('#overview').waitFor();
    const tile = await page.locator('#overview .card').first().evaluate(node => {
      const css = getComputedStyle(node);
      return { corner: css.borderRadius, background: css.backgroundColor };
    });
    await page.screenshot({ path: path.join(dir, 'tiles-' + width + '.png') });
    await page.goto(origin + '/static/search.html');
    await page.locator('#q').fill(fixtures.query);
    await page.locator('#exact button').filter({ hasText: 'Cosmo-A-current.txt' }).first().click();
    await page.evaluate(() => document.fonts.ready);
    const cdp = await context.newCDPSession(page);
    await cdp.send('DOM.enable');
    await cdp.send('CSS.enable');
    const { root } = await cdp.send('DOM.getDocument');
    const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: width === 1440 ? 'h1' : '#return-list' });
    const { fonts: painted } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId });
    const result = await page.evaluate(() => {
      const style = sel => getComputedStyle(document.querySelector(sel));
      return {
        width: innerWidth, overflow: document.documentElement.scrollWidth > innerWidth,
        heading: style('h1').fontSize, weight: style('h1').fontWeight, body: style('body').fontSize,
        shell: style('.shell').borderRadius, reading: style('#preview').backgroundColor,
        buttonHeight: style('#find button[type=submit]').minHeight, inputBorder: style('#q').borderColor
      };
    });
    await page.screenshot({ path: path.join(dir, 'search-' + width + '.png') });
    await context.setOffline(true);
    assert.ok(await page.locator('#preview').isVisible());
    assert.deepEqual(external, []);
    assert.equal(result.overflow, false);
    return { ...result, tile, fonts, painted, externalRequests: external.length };
  } finally { await browser.close(); }
}

(async () => {
  const dir = path.join(__dirname, 'evidence/d02');
  fs.mkdirSync(dir, { recursive: true });
  const results = [];
  for (const width of [1440, 390]) results.push(await measure(process.argv[2], width, dir));
  fs.writeFileSync(path.join(dir, 'metrics.json'), JSON.stringify(results, null, 2));
  assert.equal(results[0].heading, '48px');
  assert.equal(results[0].weight, '500');
  assert.equal(results[0].shell, '28px');
  for (const result of results) {
    assert.equal(result.body, '14px');
    assert.equal(result.reading, 'rgb(251, 251, 253)');
    assert.ok(parseFloat(result.buttonHeight) >= 44);
    assert.ok(result.painted.length);
  }
  console.log('Desktop/mobile search, reading surface, tiles, painted Korean fonts and local-only requests passed.');
})().catch(error => { console.error(error); process.exitCode = 1; });
