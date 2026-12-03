const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const {openTrial} = require('./browser.cjs');
const folder=process.argv[2], mode=process.argv[3] || 'verify';
const out=path.join(__dirname,'evidence/d06');
const digest=b=>createHash('sha256').update(b).digest('hex');
const write=(name,data)=>fs.writeFileSync(path.join(out,name), JSON.stringify(data,null,2)+'\n');
function href(origin,v,g,b) {return origin+'/static/evidence.html?'+new URLSearchParams({version:v,generation:g})+(b?'#block-'+b:'');}
async function staleNotice({page,origin,fixtures},before) {
  await page.goto(href(origin,fixtures.version,1,9999));
  await page.locator('#limits').filter({hasText:/위치 확인/}).waitFor();
  assert.equal(await page.locator('#blocks [aria-current=location]').count(),0);
  await page.evaluate(()=>{location.hash='block-2';});
  await page.locator('#block-2[aria-current=location]').waitFor();
  const message=await page.locator('#limits').innerText();
  const result={selectedBlock:'block-2',activePageLinks:await page.locator('#page-index [aria-current=page]').count(),message,
    staleMissingWarning:message.includes('위치 확인')};
  write(before?'red.json':'resolved-location.json',result);
  assert.equal(result.staleMissingWarning,before);
  assert.equal(result.activePageLinks,0);
}
async function main() {
  fs.mkdirSync(out,{recursive:true});
  const trial=await openTrial(folder);
  try {
    if(mode==='before') { await staleNotice(trial,true); console.log('RED exact block selected but previous missing warning persisted'); return; }
    await verify(trial);
  } finally { await trial.browser.close(); }
}
main().catch(e=>{console.error(e);process.exitCode=1;});

async function makePdf(stage, mark) {
  const {PDFDocument}=require('pdf-lib');
  const pdf=await PDFDocument.create();
  const page=pdf.addPage([600,800]);
  const texts=[`assignment ${stage} ${mark}`, `SPECTRAL${stage}${mark}`, 'deadline 2026-12-05'];
  texts.forEach((text,i)=>page.drawText(text,{x:45,y:715-75*i,size:18}));
  pdf.addPage([600,800]).drawText(`second page ${stage}`,{x:45,y:700,size:18});
  return Buffer.from(await pdf.save());
}
async function poll(check, description) {
  const deadline=Date.now()+45000;
  while(Date.now()<deadline) {const found=await check();if(found)return found; await new Promise(r=>setTimeout(r,250));}
  throw Error('Not ready: '+description);
}
async function verify(trial) {
  const { page, context, origin, fixtures, external }=trial;
  await staleNotice(trial,false);
  const mark=Date.now().toString(36).toUpperCase();
  const seed={};
  await page.goto(origin); await page.locator('#collection').waitFor();
  await page.locator('#planner-permit').check();
  for(const stage of ['OLD','NEW']) {
    const name=`D06-${mark}-${stage}.pdf`, bytes=await makePdf(stage,mark);
    if(stage==='NEW') await page.locator('#previous').selectOption(seed.OLD.version);
    const stored=page.waitForResponse(r=>r.url().includes('/files/')&&r.request().method()==='POST');
    await page.locator('#files').setInputFiles({name,mimeType:'application/pdf',buffer:bytes});
    const response=await stored; assert.ok(response.ok());
    const {version}=await response.json();
    await page.locator('#collected a').filter({hasText:name}).waitFor();
    seed[stage]={name,version,sha256:digest(bytes),q:'SPECTRAL'+stage+mark};
  }
  const get=async route=>{const response=await context.request.get(origin+route);assert.ok(response.ok(),route);return response.json();};
  async function extract(version,generation) {
    return poll(async()=>{const r=await context.request.get(origin+`/api/v1/extractions/${version}/${generation}`);return r.ok()?r.json():null;},'PDF extraction');
  }
  const first=await extract(seed.OLD.version,1), current=await extract(seed.NEW.version,1);
  for(const [stage,body] of [['OLD',first],['NEW',current]]) {
    assert.deepEqual(body.blocks.map(b=>b.anchor.page),[1,1,1,2]);
    assert.equal(body.blocks[1].text,seed[stage].q);
  }
  const proposal=await poll(async()=>(await get('/api/v1/planner')).proposals.find(p=>p.version===seed.NEW.version),'real discovered proposal');
  assert.equal(proposal.generation,1); assert.equal(proposal.references[0].block,3); assert.equal(proposal.references[0].page,1);
  const reprocessed=await page.evaluate(async version=>{
    const {csrf}=await (await fetch('/api/v1/status')).json();
    return (await fetch('/api/v1/extractions/'+version+'/reprocess',{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:'{}'})).status;
  },seed.NEW.version);
  assert.equal(reprocessed,200);
  const next=await extract(seed.NEW.version,2); assert.deepEqual(next.blocks,current.blocks);
  const historical=(await get('/api/v1/search?history=1&q='+seed.OLD.q)).results.find(r=>r.source===seed.OLD.version);
  const now=(await get('/api/v1/search?q='+seed.NEW.q)).results.find(r=>r.source===seed.NEW.version);
  assert.equal(historical.document,now.document); assert.equal(historical.generation,1); assert.equal(now.generation,2);
  const previous=await get(`/api/v1/extractions/${seed.NEW.version}/1`); assert.deepEqual(previous.blocks,current.blocks);
  const stillDiscovered=await poll(async()=>{
    const data=await get('/api/v1/collection');const f=data.files.find(f=>f.version===seed.NEW.version);return f&&!f.proposal_processing;
  },'proposal rediscovery');
  assert.ok(stillDiscovered);
  const unchanged=(await get('/api/v1/planner')).proposals.find(p=>p.id===proposal.id);
  assert.equal(unchanged.generation,1); assert.deepEqual(unchanged.references,proposal.references);
  await page.goto(origin+'/static/brief.html?view=pending&source='+seed.NEW.version);
  const review=page.locator('#proposals .entry').filter({hasText:proposal.draft.title}).getByRole('button',{name:'검토',exact:true});
  await review.click();
  const cite=page.locator('dialog[open] a[href*="evidence.html"]').first();
  const open=context.waitForEvent('page'); await cite.click();const citation=await open;
  await citation.locator('#block-3[aria-current=location]').waitFor();
  const citedUrl=new URL(citation.url());
  assert.equal(citedUrl.searchParams.get('generation'),'1'); assert.equal(citedUrl.searchParams.get('version'),seed.NEW.version);
  assert.equal(await citation.locator('#block-3 p').textContent(),unchanged.references[0].quote);
  await citation.close(); await page.keyboard.press('Escape');
  async function find(tab,q){
    await tab.goto('about:blank');await tab.goto(origin+'/static/search.html');
    await tab.locator('#q').fill(q); await tab.locator('#q').press('Enter');
  }
  await find(page,seed.NEW.q);
  await page.locator('#exact button').filter({hasText:seed.NEW.name}).click();
  await page.locator('#open').click();
  await page.locator('#block-2[aria-current=location]').waitFor();
  const route=new URL(page.url());
  assert.equal(route.searchParams.get('version'),seed.NEW.version);assert.equal(route.searchParams.get('generation'),'2');
  assert.equal(await page.locator('#block-2 p').textContent(),seed.NEW.q);
  assert.equal(await page.locator('#page-index [aria-current=page]').textContent(),'1쪽');
  await page.evaluate(()=>{location.hash='block-3'}); await page.locator('#block-3[aria-current=location]').waitFor();
  assert.equal(await page.locator('#page-index [aria-current=page]').textContent(),'1쪽');
  await page.locator('#page-index a').filter({hasText:'2쪽'}).click(); await page.locator('#block-4[aria-current=location]').waitFor();
  assert.equal(await page.locator('#page-index [aria-current=page]').textContent(),'2쪽');
  await page.evaluate(()=>{location.hash='block-9999'});await page.locator('#limits').filter({hasText:/위치 확인/}).waitFor();
  assert.equal(await page.locator('#blocks [aria-current=location],#page-index [aria-current=page]').count(),0);
  await page.evaluate(()=>{location.hash='block-2'});await page.locator('#block-2[aria-current=location]').waitFor();
  assert.doesNotMatch(await page.locator('#limits').innerText(),/정확한 원문 위치 확인/);
  async function downloadOriginal(tab) {
    const wait=tab.waitForEvent('download');await tab.locator('#original').click();const result=await wait;
    assert.equal(result.suggestedFilename(),seed.NEW.name);return digest(fs.readFileSync(await result.path()));
  }
  const pageIndexContrast = await page.locator('#page-index a:not([aria-current=page])').first().evaluate(el=>{
    const luminance=rgb=>rgb.match(/[\d.]+/g).slice(0,3).map(Number).map(n=>n/255).map(n=>n<=.04045?n/12.92:((n+.055)/1.055)**2.4).reduce((sum,n,i)=>sum+n*[.2126,.7152,.0722][i],0);
    const ink=getComputedStyle(el).color, paper=getComputedStyle(el.closest('.paper')).backgroundColor;
    const [low,high]=[luminance(ink),luminance(paper)].sort((a,b)=>a-b);return {ink,paper,ratio:(high+.05)/(low+.05)};
  });
  assert.ok(pageIndexContrast.ratio >= 4.5, JSON.stringify(pageIndexContrast));
  const beforeHash=await downloadOriginal(page);assert.equal(beforeHash,seed.NEW.sha256);
  await page.evaluate(()=>document.fonts.ready);await page.screenshot({path:path.join(out,'evidence-desktop.png')});
  const twin=await context.newPage();await twin.goto(page.url());
  async function showEditor(tab){
    const input=tab.locator('#edit [name=note]');
    if(!await input.isVisible()) {
      const details=input.locator('xpath=ancestor::details');
      for(const wrapper of await details.all()) if(!await wrapper.evaluate(e=>e.open))await wrapper.locator(':scope > summary').click();
    }
    await input.waitFor(); await tab.locator('#edit-status').filter({hasText:/편집.*판/}).waitFor({state:'attached'});
    return input;
  }
  const a=await showEditor(page), b=await showEditor(twin);
  const stamp='소유자 편집 '+mark; await a.fill(stamp); await b.fill('동시 편집 '+mark);
  async function save(tab,expected) {
    const reply=tab.waitForResponse(r=>r.url().endsWith('/edits')&&r.request().method()==='POST');
    await tab.locator('#edit button[type=submit]').click();assert.equal((await reply).status(),expected);
  }
  await save(page,200);await save(twin,409);
  await twin.locator('#edit-status').filter({hasText:/다른 창/}).waitFor({state:'attached'});
  await twin.reload();const reopened=await showEditor(twin);assert.equal(await reopened.inputValue(),stamp);
  const edits=await get(`/api/v1/files/${seed.NEW.version}/edits`);assert.equal(edits.fields.note,stamp);assert.equal(edits.sha256,seed.NEW.sha256);
  const afterHash=await downloadOriginal(twin);assert.equal(afterHash,beforeHash);
  await twin.close();
  await page.goto(href(origin,seed.OLD.version,1,2));await page.locator('#block-2[aria-current=location]').waitFor();
  assert.equal(await page.locator('#block-2 p').textContent(),seed.OLD.q);
  await find(page,seed.NEW.q);await page.locator('#exact button').filter({hasText:seed.NEW.name}).click();await page.locator('#open').click();
  await page.locator('#block-2[aria-current=location]').waitFor();await page.locator('#back-search').click();
  await page.locator('#exact [aria-pressed=true]').waitFor();assert.equal(await page.locator('#q').inputValue(),seed.NEW.q);
  const copyCase=await get('/api/v1/search?q=Fixture%20only');const copy=copyCase.results.find(r=>r.origin==='link');assert.ok(copy);
  await find(page,'Fixture only');await page.locator('#exact button').filter({hasText:copy.title}).click();
  const cached=page.waitForEvent('download');await page.locator('#open').click();const got=await cached;
  const copyBytes=fs.readFileSync(await got.path());const snapshot=await context.request.get(origin+fixtures.copyPath);
  assert.equal(snapshot.status(),200);assert.equal(digest(copyBytes),digest(await snapshot.body()));
  assert.ok(copyBytes.toString().includes('Fixture only')); assert.equal(new URL(page.url()).pathname,'/static/search.html');
  const absentGen=await context.newPage();await absentGen.goto(href(origin,seed.NEW.version,97,2));
  await absentGen.locator('#limits').filter({hasText:/확인|열|없|실패/}).waitFor();
  assert.equal(await absentGen.locator('#blocks li').count(),0);await absentGen.close();
  assert.deepEqual(external,[]);
  write('integration.json',{seed,logicalDocument:now.document,oldGeneration:historical.generation,newGeneration:now.generation,
    pages:next.blocks.map(b=>b.anchor.page),oldCitation:{id:proposal.id,href:citedUrl.pathname+citedUrl.search+citedUrl.hash,quote:unchanged.references[0].quote},
    missingBlockSelected:0,missingGenerationDisplayedBlocks:0,missingPageForTextHighlights:0,
    firstSave:200,concurrentSave:409,reopenedNote:edits.fields.note,annotationRevision:edits.revision,originalBefore:beforeHash,originalAfter:afterHash,
    searchReturn:seed.NEW.q,pageIndexContrast,snapshotSHA256:digest(copyBytes),snapshotBytes:copyBytes.length,external});
  console.log('PASS actual PDF versions, re-extraction, old citation, original hashes, edit conflict/reopen, saved URL and search return');
}
