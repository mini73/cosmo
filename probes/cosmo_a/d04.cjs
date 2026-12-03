const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { openTrial } = require('./browser.cjs');
const folder = process.argv[2], seedOnly = process.argv[3] === 'seed';
const out = process.argv[4] || (!seedOnly && fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'cosmo-d04-evidence-')));
const fixturePath = path.join(folder, 'fixtures.json');
const { project } = JSON.parse(fs.readFileSync(path.join(folder, 'trial.json')));
assert.match(project, /^cosmo-a-[a-f0-9]{16}$/);
function sql(statement) {
  return execFileSync('docker', ['exec', project + '-db-1', 'psql', '-XAt', '-v', 'ON_ERROR_STOP=1', '-U', 'postgres', '-c', statement], { encoding: 'utf8' }).trim();
}
const dispatches = () => Number(sql('SELECT coalesce(sum(dispatches),0) FROM ai_run'));
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function search(page, q) {
  const requested = page.waitForResponse(r => new URL(r.url()).pathname === '/api/v1/search' && new URL(r.url()).searchParams.get('q') === q);
  await page.locator('#q').fill(q); await page.locator('#q').press('Enter');
  const response = await requested;
  assert.equal(response.status(), 200);
  return await response.json();
}
async function seed(page, context, origin) {
  const names = ['수업 개요', '시험 대비', '학생 노트', '강연 내용', '교수 설명', '주제 복습'];
  const files = names.map((s, i) => ({ name: 'D04-수업자료-' + (i+1) + '.txt', mimeType: 'text/plain',
    buffer: Buffer.from(s+'\nA professor gives an academic presentation to students at a university.\n'+s) }));
  files.push({ name: 'D04-original.txt', mimeType: 'text/plain', buffer: Buffer.from('classroom lecture\nThis is the academic presentation schedule for students.') },
    { name: 'D04-partial.png', mimeType: 'image/png', buffer: fs.readFileSync(path.join(__dirname, '../../generated/edges/low-0.png')) });
  await page.goto(origin); await page.locator('#collection:visible').waitFor();
  await page.locator('#files').setInputFiles(files);
  await page.locator('#collected a').filter({ hasText: 'D04-partial.png' }).waitFor();
  const limit = Date.now()+90000;
  let lecture, partial;
  while (Date.now()<limit) {
    const data = await (await context.request.get(origin+'/api/v1/collection')).json();
    partial = data.files.find(f => f.name === 'D04-partial.png');
    if (partial?.extraction === 'partial') {
      lecture = await (await context.request.get(origin+'/api/v1/search', { params: { q:'classroom lecture' } })).json();
      if (!lecture.semantic_limit && lecture.similar.length >= 4) break;
    }
    await sleep(450);
  }
  assert.equal(partial?.extraction, 'partial');
  assert.ok(lecture && !lecture.semantic_limit && lecture.similar.length >= 4, JSON.stringify(lecture));
  const seed = { partial: partial.version, semanticQuery: 'classroom lecture', exactRows: lecture.results.map(r=>r.source),
    semanticRows: lecture.similar.map(r=>({ source:r.source, title:r.title, block:r.block })) };
  const fixtures = JSON.parse(fs.readFileSync(fixturePath));
  fs.writeFileSync(fixturePath + '.new', JSON.stringify({...fixtures, d04:seed}, null, 2), { mode: 0o600 });
  fs.renameSync(fixturePath + '.new', fixturePath);
  if (out) fs.writeFileSync(path.join(out, 'fixtures.json'), JSON.stringify(seed, null, 2)+'\n');
  console.log('Parser partial + real semantic rows:', lecture.results.length, lecture.similar.length);
}
async function main() {
  if (out) { fs.mkdirSync(out,{recursive:true}); console.log('Evidence:', out); }
  const trial = await openTrial(folder);
  try {
    if (seedOnly) { await seed(trial.page, trial.context, trial.origin); return; }
    await verify(trial);
  } finally { await trial.browser.close(); }
}
main().catch(e=>{ console.error(e); process.exitCode=1; });

async function verify({ page, context, fixtures, origin, external }) {
  const seeded = fixtures.d04;
  assert.ok(seeded, 'Seed this trial with d04.cjs <trial> seed first');
  const records = JSON.parse(sql(`SELECT json_agg(r) FROM (
    SELECT v.id AS source,v.document_id AS document,v.name AS title,v.name AS provenance,v.created AS stored_at,j.generation,j.status
    FROM original_version v JOIN extract_job j ON j.version=v.id
    UNION ALL SELECT l.id,l.id,t.title,l.url,t.created,t.id,'ready' FROM collected_link l JOIN link_attempt t ON t.link=l.id AND t.raw IS NOT NULL) r`));
  const ids = { current: fixtures.version, old: fixtures.old, copy: fixtures.copyPath.split('/')[4], partial:seeded.partial };
  assert.equal(records.find(r=>r.source===ids.old).document, fixtures.document);
  assert.notEqual(ids.old, ids.current);
  const before = dispatches(), aiWrites = [], cases = [], states = [];
  context.on('request',r=>{ if(r.method()==='POST' && new URL(r.url()).pathname.startsWith('/api/v1/assistant/')) aiWrites.push(new URL(r.url()).pathname); });
  async function startSearch() { await page.goto('about:blank'); await page.goto(origin+'/static/search.html'); await page.locator('#q').waitFor(); }
  async function selectAt(kind, q, width) {
    await startSearch();
    if (kind==='old') {
      const history=page.locator('#find input[name=history]');
      if (!await history.isVisible()) await page.locator('#find summary').first().click();
      await history.check();
    }
    const data = await search(page,q);
    const db = records.find(r=>r.source===ids[kind]);
    const row = data.results.find(r=>r.source===db.source);
    assert.ok(row, 'Missing real result '+JSON.stringify({width,kind,q,exact:data.results.map(r=>r.source)}));
    assert.equal(row.document,db.document); assert.equal(row.title,db.title);
    assert.equal(row.provenance,db.provenance); assert.equal(Date.parse(row.stored_at),Date.parse(db.stored_at));
    assert.equal(row.status,db.status); assert.equal(row.generation,db.generation);
    assert.equal(row.original_version,kind==='copy'?null:db.source);
    assert.equal(kind==='copy'?row.copy_revision:row.extraction_generation,db.generation);
    const button=page.locator('#exact button').filter({hasText:row.title}).first();
    await button.waitFor();
    const list=await button.locator('xpath=ancestor::li[1]').innerText();
    await button.click();
    const meta=await page.locator('#result-meta').innerText();
    const position=await page.locator('#match-kind').innerText();
    const date=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(db.stored_at));
    for(const text of [list,meta]) {
      for(const expected of [kind==='copy'?'수집 사본 '+row.copy_revision:row.original_version,db.provenance,date,kind==='partial'?'일부 추출':'완료'])
        assert.ok(text.includes(expected),JSON.stringify({kind,expected,text}));
    }
    const evidence = await page.locator('#open').getAttribute('href');
    if(kind==='copy') { assert.equal(evidence,fixtures.copyPath); assert.doesNotMatch(meta,/원본 버전/); }
    else {
      assert.ok(evidence.includes(row.original_version) && evidence.includes('generation='+row.generation));
      if(row.block>0) {assert.ok(evidence.endsWith('#block-'+row.block));assert.ok(position.includes('블록 '+row.block));}
    }
    assert.equal(await page.locator('#title').textContent(),row.title);
    assert.equal(await page.locator('#excerpt').textContent(),row.snippet);
    cases.push({ width, kind, source:row.source, document:row.document, title:row.title, list, meta, position, expectedStoredAt:db.stored_at, evidence });
    if(kind==='current') {
      await page.evaluate(()=>document.fonts.ready);
      await page.screenshot({path:path.join(out,`search-${width}.png`)});
    }
  }
  async function filterToAbsentFormat() {
    await startSearch();
    const f=page.locator('#find [name=format]');
    if(!await f.isVisible()) await page.locator('#find summary').first().click();
    if(await f.evaluate(e=>e.tagName)==='SELECT') {
      const choices=await f.locator('option').evaluateAll(items=>items.map(i=>i.value));
      const absent=choices.find(v=>['pptx','xlsx','mp3','docx','hwp','pdf'].includes(v));
      assert.ok(absent); await f.selectOption(absent);
    } else await f.fill('odt');
  }
  for(const width of [1440,390]) {
    await page.setViewportSize({width,height:width===1440?980:844});
    await selectAt('current',fixtures.query,width); await selectAt('old','COSMODELTA-V1',width);
    await selectAt('copy','Fixture only',width); await selectAt('partial','D04-partial.png',width);
    await filterToAbsentFormat();
    const zero = await search(page,'빈 검색 결과');
    assert.equal(zero.results.length,0); assert.equal(zero.similar.length,0); assert.equal(zero.semantic_limit,null);
    await page.waitForFunction(()=>document.querySelector('#similar-count')?.textContent.includes('0건'));
    const empty = await page.locator('#message').innerText();
    const emptyCounts = await page.locator('#similar-count').textContent();
    const visibleSimilar = await page.locator('#similar-total').innerText();
    assert.match(emptyCounts, /0건/); assert.match(visibleSimilar, /0건/);
    const encoder=project+'-encoder-1'; let unknown;
    execFileSync('docker',['pause',encoder]);
    try {
      const partialSearch=await search(page,'의미 검색 연결 미확인');
      assert.equal(partialSearch.results.length,0); assert.equal(partialSearch.similar.length,0);
      assert.ok(partialSearch.semantic_limit);
      await page.locator('#similar-count').filter({hasText:'확인 불가'}).waitFor({state:'attached'});
      unknown=await page.locator('#similar-count').textContent();
      assert.doesNotMatch(unknown,/0건/);
    } finally { execFileSync('docker',['unpause',encoder]); }
    await page.route('**/api/v1/search?*',r=>r.fulfill({status:503,json:{error:'합성 검증 조회 중단'}}));
    const broken=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/v1/search' && r.status()===503);
    await page.locator('#q').fill('장애 시험'); await page.locator('#q').press('Enter'); await broken;
    await page.locator('#retry-search:visible').waitFor();
    const error=await page.locator('#message').innerText(); assert.match(error,/실패/);
    const countOnError=await page.locator('#exact-count').innerText(); assert.doesNotMatch(countOnError,/0건/);
    states.push({width,normalEmpty:empty,normalEmptySimilarCount:emptyCounts,visibleEmptySimilarTotal:visibleSimilar,realEncoderUnavailable:unknown,
      httpFailureInjection:503,error,countOnError});
    await page.unroute('**/api/v1/search?*');
  }
  const after=dispatches(); assert.equal(before,after); assert.deepEqual(aiWrites,[]); assert.deepEqual(external,[]);
  fs.writeFileSync(path.join(out,'integration.json'),JSON.stringify({project,cases,states,dispatchesBefore:before,dispatchesAfter:after,aiWrites,external},null,2)+'\n');
  console.log('PASS 8 real DB/browser card comparisons, 6 state cases, AI writes and dispatch delta 0');
}
