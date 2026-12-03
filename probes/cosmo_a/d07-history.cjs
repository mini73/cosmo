const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {randomUUID}=require('node:crypto');
const {execFileSync}=require('node:child_process');
const {openTrial}=require('./browser.cjs');

async function run(folder) {
  const {page,browser,fixtures,origin,external}=await openTrial(folder);
  const {project}=JSON.parse(fs.readFileSync(path.join(folder,'trial.json')));
  assert.match(project,/^cosmo-a-[0-9a-f]{16}$/);
  function psql(sql,variables={}) {
    const args=['exec','-i',project+'-db-1','psql','-XqAt','-U','postgres','-v','ON_ERROR_STOP=1'];
    for(const [key,value] of Object.entries(variables))args.push('-v',key+'='+value);
    return execFileSync('docker',args,{input:sql,encoding:'utf8'}).trim();
  }
  try {
    const response=await page.request.get(origin+'/api/v1/extractions/'+fixtures.undated+'/1');
    assert.equal(response.status(),200);
    const quote=(await response.json()).blocks[0].text;
    const id=randomUUID(),text='D07 보관 답변 '+id;
    const sources=[{version:fixtures.undated,generation:1}];
    const answer={parts:[{status:'answered',text,citations:[{...sources[0],block:1,quote}]}]};
    const sql="INSERT INTO ai_record(id,purpose,question,model,policy_revision,sources,answer,cache_key) VALUES (:'id'::uuid,'ask','보관 근거 확인','synthetic-history-fixture',1,:'sources'::jsonb,:'answer'::jsonb,:'id');";
    psql(sql,{id,sources:JSON.stringify(sources),answer:JSON.stringify(answer)});
    const count=()=>Number(psql('SELECT coalesce(sum(dispatches),0) FROM ai_run;'));
    const before=count();
    const sent=[];
    page.on('request',r=>{
      if(r.method()==='POST' && /\/assistant\/(ask|summary|classify)$/.test(new URL(r.url()).pathname))sent.push(new URL(r.url()).pathname);
    });
    async function permission(allowed) {
      const r=await page.evaluate(async ({version,allowed})=>{
        const {api}=await import('/static/local-api.mjs');
        return api('/api/v1/assistant/permission',{version,generation:1,purpose:'ask',material:'text',background:false,allowed});
      },{version:fixtures.undated,allowed});
      assert.ok(r.message);
    }
    await page.goto(origin+'/static/brief.html');
    await permission(true);
    await page.locator('#local-tools > summary').click();
    await page.getByRole('link',{name:/저장.*답변|보관.*답변|답변 이력/}).first().click();
    const list=page.locator('#answers');
    const row=list.locator('li').filter({hasText:text});await row.waitFor();
    const copies=[];
    if(process.argv[4]==='--save-outputs'){
      for(const [format,label] of [['table','비교표'],['summary','요약'],['note','정리문']]){
        const reply=page.waitForResponse(r=>r.url().endsWith('/history/'+id+'/save') && r.request().method()==='POST');
        await row.getByRole('button',{name:label+' 새 자료로 저장'}).click();
        const saved=await reply;assert.equal(saved.status(),201);const {version}=await saved.json();
        const orig=await page.request.get(origin+'/api/v1/originals/'+version);assert.equal(orig.status(),200);
        assert.ok((await orig.text()).includes('/static/evidence.html?version='+fixtures.undated+'&generation=1#block-1'));
        copies.push({format,version});
      }
      assert.equal(new Set(copies.map(c=>c.version)).size,3);
    }
    await row.getByRole('link',{name:quote,exact:true}).click();
    const selected=page.locator('#blocks [aria-current="location"]');await selected.waitFor();
    assert.equal(await selected.getAttribute('id'),'block-1');assert.match(await selected.innerText(),new RegExp(quote));
    assert.equal(new URL(page.url()).searchParams.get('version'),fixtures.undated);
    await permission(false);
    await page.goto(origin+'/static/brief.html');
    await page.locator('#local-tools > summary').click();
    await page.getByRole('link',{name:/저장.*답변|보관.*답변|답변 이력/}).first().click();
    await list.getByText(/근거 권한 철회/).first().waitFor();
    assert.equal(await list.getByText(text,{exact:true}).count(),0);
    const record=(await (await page.request.get(origin+'/api/v1/assistant/history')).json()).records.find(r=>r.id===id);
    assert.equal(record.answer,null);assert.equal(record.question,null);
    assert.equal(before,0);assert.equal(count(),0);assert.deepEqual(sent,[]);assert.deepEqual(external,[]);
    const out=process.argv[3] || path.join(__dirname,'evidence/d07');
    fs.mkdirSync(out,{recursive:true});
    fs.mkdirSync(out,{recursive:true});
    fs.writeFileSync(path.join(out,'saved-history.json'),JSON.stringify({project,record:id,source:fixtures.undated,generation:1,block:1,
      setup:'synthetic historical ai_record inserted in disposable SQL; permissions changed via product API',
      copies,visibleWithConsent:true,redactedAfterWithdrawal:true,externalGenerationRequests:sent,dispatchBefore:before,dispatchAfter:count(),external},null,2)+'\n');
    console.log('PASS real stored answer, exact citation and redaction after withdrawal; dispatch 0');
  }finally{await browser.close();}
}
run(process.argv[2]).catch(error=>{console.error(error);process.exitCode=1;});
