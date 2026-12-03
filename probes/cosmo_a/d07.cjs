const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {execFileSync}=require('node:child_process');
const {openTrial}=require('./browser.cjs');
const folder=process.argv[2], before=process.argv[3]==='before';
const {project}=JSON.parse(fs.readFileSync(path.join(folder,'trial.json')));
assert.match(project,/^cosmo-a-[0-9a-f]{16}$/);
const dir=process.argv[4] || path.join(__dirname,'evidence/d07');
fs.mkdirSync(dir,{recursive:true});
const record=(name,item)=>fs.writeFileSync(path.join(dir,name),JSON.stringify(item,null,2)+'\n');
const sql=text=>execFileSync('docker',['exec',project+'-db-1','psql','-XAt','-U','postgres','-v','ON_ERROR_STOP=1','-c',text],{encoding:'utf8'}).trim();
async function main(){
  fs.mkdirSync(dir,{recursive:true});
  const trial=await openTrial(folder);
  try { const { page,origin }=trial;
    if(before){
      await page.goto(origin+'/static/brief.html');await page.locator('#proposals .entry').first().waitFor();
      assert.equal(await page.locator('#domain').inputValue(),'전체');
      await page.locator('#question').fill('합성 D07 전체 초안');
      const response=page.waitForResponse(r=>r.url().endsWith('/planner/chat')&&r.request().method()==='POST');
      await page.locator('#question').press('Enter'); const r=await response;
      await page.waitForFunction(()=>document.querySelector('#question').value==='');
      assert.equal(r.status(),200);
      record('red.json',{expected:'전체에서 초안 유지, 질문 POST 0',observed:{localQuestionPost:1,requestStatus:r.status(),draft:await page.locator('#question').inputValue(),externalInference:0}});
      console.log('RED unspecified domain sent one local chat and cleared draft');return;
    }
    await verify(trial);
  }finally{await trial.browser.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});

async function verify({page,context,origin,fixtures,external}) {
  const version=fixtures.version;
  const id=fixtures.proposals[version];
  const aiBefore=Number(sql('SELECT coalesce(sum(dispatches),0) FROM ai_run'));
  const approvalsBefore=Number(sql('SELECT count(*) FROM planner_approval'));
  assert.equal(sql("SELECT json_build_array(paused,wait_reason) FROM assistant_settings WHERE id=1"), '[false, ""]');
  const get=async p=>{const r=await context.request.get(origin+p);assert.equal(r.status(),200,p);return r.json();};
  const planner=()=>get('/api/v1/planner');
  const proposal=(await planner()).proposals.find(p=>p.id===id);
  assert.ok(proposal&&proposal.version===version&&proposal.state==='discovered');
  const aiPosts=[], chatBodies=[], approvals=[], results=[];
  context.on('request',r=>{
    if(r.method()!=='POST')return;
    const url=new URL(r.url()).pathname;
    if(url.startsWith('/api/v1/assistant/'))aiPosts.push(url);
    if(url.endsWith('/approve'))approvals.push(url);
    if(url.endsWith('/planner/chat'))chatBodies.push(r.postDataJSON());
  });
  function row(scope) {return page.locator(scope+` .entry[data-proposal="${id}"]`).first();}
  const editor=page.locator('#editor');
  const current=()=>row('#proposals');
  async function stateText(snippet) {
    await page.evaluate(()=>dispatchEvent(new Event('focus')));
    await page.waitForFunction(s=>document.querySelector('#analysis-state')?.textContent.includes(s),snippet);
    return page.locator('#analysis-state').textContent();
  }
  async function action(button,where) {
    const response=page.waitForResponse(r=>r.url().endsWith(where)&&r.request().method()==='POST');
    await button.click(); const r=await response;assert.ok(r.ok());return r.json();
  }
  for(const width of [1440,390]) {
    await page.setViewportSize({width,height:width===1440?980:844});
    await page.goto(origin+'/static/brief.html');await current().waitFor();
    if(await page.locator('#domain').inputValue()!=='전체')await domain('전체');
    async function domain(choice){
      if(await page.locator('#domain').isVisible())await page.locator('#domain').selectOption(choice);
      else await page.locator(`#domain-tabs button[data-domain="${choice}"]`).click();
      assert.equal(await page.locator('#domain').inputValue(),choice);
    }
    const draft='D07 '+width+' 분야별 합성 질문 '+Date.now();
    const question=page.locator('#question'); const submit=page.locator('#chat button[type=submit]');
    await question.fill(draft);assert.ok(await submit.isDisabled());
    const postCount=chatBodies.length;
    await question.press('Enter');assert.equal(await question.inputValue(),draft);
    await domain('업무');assert.equal(await question.inputValue(),draft);
    assert.equal(await current().count(),0);
    await domain('과제');await current().waitFor();assert.equal(await question.inputValue(),draft);
    assert.equal(chatBodies.length,postCount);
    if(!await page.locator('#source').isVisible())await page.locator('#local-tools > summary').click();
    await page.locator('#source').selectOption(version);
    const response=await action(submit,'/api/v1/planner/chat');
    assert.equal(response.method,'로컬 원문 확인');assert.equal(response.proposal,id);
    assert.ok(response.response.includes(proposal.facts.evidence[0].quote));
    assert.deepEqual(chatBodies.at(-1),{question:draft,domain:'과제',version});
    await page.locator('#messages').getByText(draft,{exact:true}).waitFor();
    const pageOverflow=await page.evaluate(()=>Math.max(0,document.documentElement.scrollWidth-innerWidth));
    assert.equal(pageOverflow,0);
    await page.screenshot({path:path.join(dir,`lens-${width}.png`)});
    const review=current().getByRole('button',{name:'검토',exact:true});
    await review.click();await editor.locator('form').waitFor();
    const title=editor.getByLabel('제목',{exact:true}), day=editor.getByLabel('확정 날짜');
    if(!await title.isVisible())await editor.getByText('제안 내용 편집',{exact:true}).click();
    const titleDraft='보관 전 관측 초안 '+width, dateDraft='2028-12-04';
    await title.fill(titleDraft);await day.fill(dateDraft);
    const cite=editor.locator('a[href*="review=1"]').first();const ref=proposal.references[0];
    const opened=context.waitForEvent('page');await cite.click();const src=await opened;
    await src.locator('#block-'+ref.block+'[aria-current=location]').waitFor();
    const url=new URL(src.url());assert.equal(url.searchParams.get('version'),version);assert.equal(url.searchParams.get('generation'),String(proposal.generation));
    assert.equal(url.hash,'#block-'+ref.block);assert.ok((await src.locator('#block-'+ref.block+' p').innerText()).includes(ref.quote));
    const closed=src.waitForEvent('close');await src.locator('#back-search').click();await closed;
    await page.bringToFront();
    assert.equal(await title.inputValue(),titleDraft);assert.equal(await day.inputValue(),dateDraft);
    await page.waitForFunction(()=>document.activeElement?.closest('#editor')!==null);
    const focusOnReturn=await page.evaluate(()=>({tag:document.activeElement.tagName,text:document.activeElement.textContent}));
    assert.match(focusOnReturn.text,/원문 근거/);
    await page.screenshot({path:path.join(dir,`review-${width}.png`)});
    await page.keyboard.press('Escape');await editor.waitFor({state:'hidden'});
    await page.waitForFunction(pid=>document.activeElement?.closest('[data-proposal]')?.dataset.proposal===pid,id);
    const activeText=await page.evaluate(()=>document.activeElement.textContent);assert.equal(activeText,'검토');
    assert.equal((await planner()).proposals.find(p=>p.id===id).draft.title,proposal.draft.title);
    await action(current().getByRole('button',{name:'보류',exact:true}),'/'+id+'/hold');
    await current().waitFor({state:'detached'});
    assert.equal((await planner()).proposals.find(p=>p.id===id).state,'held');
    if(!await page.locator('#review-history').evaluate(e=>e.open))await page.locator('#review-history > summary').click();
    await action(row('#past-proposals').getByRole('button',{name:'재검토',exact:true}),'/'+id+'/revisit');await current().waitFor();
    await action(page.locator('#permit'),'/sources/'+version);await current().waitFor({state:'detached'});
    assert.equal((await planner()).sources.find(s=>s.version===version).allowed,false);
    assert.equal(await page.locator('#messages').getByText(draft,{exact:true}).count(),0);
    await action(page.locator('#permit'),'/sources/'+version);await current().waitFor();
    const initial=await get('/api/v1/assistant/state');assert.equal(initial.saved_grants,0);assert.equal(initial.dispatches,aiBefore);
    const blocked=await stateText('차단');
    let paused,manual;
    try {
      sql("UPDATE assistant_settings SET paused=true WHERE id=1"); paused=await stateText('일시 정지');
      assert.equal((await get('/api/v1/assistant/state')).paused,true);await current().waitFor();
      sql("UPDATE assistant_settings SET paused=false,wait_reason='수동 재개 필요' WHERE id=1");manual=await stateText('수동 재개');
      assert.equal((await get('/api/v1/assistant/state')).wait,'수동 재개 필요');
      await current().waitFor();await page.locator('#messages').getByText(draft,{exact:true}).waitFor();
    }finally{sql("UPDATE assistant_settings SET paused=false,wait_reason='' WHERE id=1");}
    results.push({width,proposal:id,version,reference:url.pathname+url.search+url.hash,referenceQuote:ref.quote,
      draftOnReturn:{title:titleDraft,date:dateDraft},sourceReturnFocus:focusOnReturn,cardReturnFocus:activeText,allViewQuestionPOSTs:0,
      pageOverflow,chosenDomain:'과제',localReply:response.method,localSourceRevokedHidesProposalAndReply:true,savedAIPermissions:initial.saved_grants,
      blocked,paused,manual,heldAndRestored:true});
  }
  assert.deepEqual(aiPosts,[]);assert.deepEqual(approvals,[]);assert.deepEqual(external,[]);
  const aiAfter=Number(sql('SELECT coalesce(sum(dispatches),0) FROM ai_run'));
  const approvalsAfter=Number(sql('SELECT count(*) FROM planner_approval'));assert.equal(aiAfter,aiBefore);assert.equal(approvalsAfter,approvalsBefore);
  record('integration.json',{project,results,aiPosts,approvalPOSTs:approvals,dispatchesBefore:aiBefore,dispatchesAfter:aiAfter,approvalsBefore,approvalsAfter,external});
  console.log('PASS review/draft/citation/focus, local permissions and account states at two widths, approval POSTs and external dispatch delta 0');
}
