const path = require('node:path');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const { openTrial } = require('./browser.cjs');

async function run() {
  const { page, browser, fixtures, origin, external } = await openTrial(process.argv[2]);
  const dir = path.join(__dirname, 'evidence', 'before');
  fs.mkdirSync(dir, { recursive: true });
  try {
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: width === 1440 ? 980 : 844 });
      for (const [screen, url] of [
        ['home', '/static/home.html'], ['search', '/static/search.html'],
        ['evidence', '/static/evidence.html?version=' + fixtures.version + '&generation=' + fixtures.generation + '#block-' + fixtures.block],
        ['lens', '/static/brief.html']
      ]) {
        await page.goto(origin + url);
        if (screen === 'search') {
          await page.locator('#q').fill(fixtures.query);
          await page.locator('#exact button').filter({ hasText: 'Cosmo-A-current.txt' }).first().click();
        } else if (screen === 'evidence') await page.locator('#blocks li').first().waitFor();
        else if (screen === 'lens') await page.locator('#proposals .entry').first().waitFor();
        else await page.waitForFunction(() => document.querySelector('#rail-owner-state')?.textContent.includes('해제'));
        await page.evaluate(() => document.fonts.ready);
        await page.screenshot({ path: path.join(dir, screen + '-' + width + '.png') });
      }
    }
    assert.deepEqual(external, []);
    console.log('Captured 8 baseline views. External browser requests: 0.');
  } finally { await browser.close(); }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
