const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { openTrial } = require('./browser.cjs');
const hash = data => createHash('sha256').update(data).digest('hex');

async function run() {
  const [folder, resultPath] = process.argv.slice(2);
  const { page, context, browser, origin, external } = await openTrial(folder);
  try {
    const name = 'CosmoStoredBinary.bin';
    const bytes = Buffer.from([0x83, 0xe0, 0x02, 0x00, 0x44, 0x31, 0xff]);
    await page.goto(origin); await page.locator('#collection:visible').waitFor();
    const stored = page.waitForResponse(r => r.url().includes('/files/') && r.request().method() === 'POST');
    await page.locator('#files').setInputFiles({ name, buffer: bytes, mimeType: 'application/octet-stream' });
    const response = await stored;
    assert.ok(response.ok());
    const { version } = await response.json();
    let status;
    const deadline = Date.now() + 20000;
    while (Date.now() < deadline) {
      const { files } = await (await context.request.get(origin + '/api/v1/collection')).json();
      status = files.find(f => f.version === version)?.extraction;
      if (status === 'unsupported') break;
      await new Promise(resolve => setTimeout(resolve, 250));
    }
    assert.equal(status, 'unsupported');
    await page.goto(origin + '/static/search.html');
    await page.locator('#q').fill(name);
    const searched = page.waitForResponse(r => new URL(r.url()).pathname === '/api/v1/search' && new URL(r.url()).searchParams.get('q') === name);
    await page.locator('#q').press('Enter');
    const search = await searched;
    const row = (await search.json()).results.find(r => r.source === version);
    assert.ok(row); assert.equal(row.status, status); assert.equal(row.generation, 0); assert.equal(row.block, 0);
    assert.equal(row.extraction_generation, null); assert.equal(row.original_version, version);
    await page.locator('#exact button').filter({hasText: name}).click();
    await page.locator('#open').click();
    const target = new URL(page.url());
    assert.equal(target.pathname, '/static/evidence.html'); assert.equal(target.hash, '');
    assert.equal(target.searchParams.get('generation'), '0'); assert.equal(target.searchParams.get('version'), version);
    await page.locator('#limits').filter({hasText:'근거 블록이 없습니다'}).waitFor();
    assert.equal(await page.locator('#blocks li').count(), 0);
    const expected = '/api/v1/originals/' + version;
    assert.equal(await page.locator('#original').getAttribute('href'), expected);
    const downloaded = page.waitForEvent('download');
    await page.locator('#original').click();
    const download = await downloaded;
    assert.equal(download.suggestedFilename(), name);
    const downloadedHash = hash(fs.readFileSync(await download.path()));
    assert.equal(downloadedHash, hash(bytes)); assert.deepEqual(external, []);
    const result = {project:JSON.parse(fs.readFileSync(path.join(folder,'trial.json'))).project,name, version, actualParserStatus:status,
      searchStatus:search.status(), queryResult:{originalVersion:row.original_version,generation:row.generation,block:row.block},
      evidence:target.pathname + target.search, visibleBlocks:0, message:await page.locator('#limits').innerText(),
      originalHref:expected, uploadedSHA256:hash(bytes), downloadedSHA256:downloadedHash, downloadBytes:bytes.length, external};
    if (resultPath) fs.writeFileSync(resultPath, JSON.stringify(result,null,2)+'\n');
    console.log('PASS stored-only file opens evidence without a fabricated block; original download exactly matches uploaded bytes');
  } finally { await browser.close(); }
}
run().catch(e=>{ console.error(e); process.exitCode=1; });
