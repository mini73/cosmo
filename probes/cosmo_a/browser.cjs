const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

async function openTrial(folder, options = {}) {
  const read = name => JSON.parse(fs.readFileSync(path.join(folder, name)));
  const { project, origin, port } = read('trial.json');
  assert.match(project, /^cosmo-a-[a-f0-9]{16}$/);
  assert.ok(port > 1024 && port !== 8765 && origin === 'http://127.0.0.1:' + port);
  const browser = await chromium.launch({ channel: 'chrome' });
  const context = await browser.newContext({
    storageState: path.join(folder, 'session.json'),
    viewport: { width: 1440, height: 980 },
    ...options
  });
  const external = [];
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin === origin) return route.continue();
    external.push({ host: url.host, type: route.request().resourceType() });
    return route.abort();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(7500);
  return { browser, context, page, origin, fixtures: read('fixtures.json'), external };
}
async function waitForVisibleFrame(page) {
  await page.waitForFunction(() => !document.documentElement.hasAttribute('data-session-covered'));
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const finite = document.getAnimations().filter(a => a.effect?.getTiming().iterations !== Infinity);
    await Promise.allSettled(finite.map(a => a.finished));
  });
}
function dayEvidence(day) {
  return path.join(process.env.COSMO_DAYS || path.join(__dirname, 'evidence/days'), day);
}
module.exports = { openTrial, waitForVisibleFrame, dayEvidence };
