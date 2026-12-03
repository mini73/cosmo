// Exercise each distinct choice surface on disposable product data, without dispatching AI.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {openTrial}=require('./browser.cjs');
const [trial,destination]=process.argv.slice(2);
(async()=>{
  const {browser,page,context,origin,fixtures,external}=await openTrial(trial,{hasTouch:true});
  const {password}=JSON.parse(fs.readFileSync(path.join(trial,'trial.json')));
  assert.equal((await context.request.post(origin+'/login',{headers:{Origin:origin},data:{password}})).status(),200);
  const rows=[],messages=[],writes=[];
  page.on('pageerror',e=>messages.push(e.message));
  page.on('request',r=>{if(r.method()==='POST')writes.push(new URL(r.url()).pathname)});
  const folder=path.resolve(destination);
  fs.mkdirSync(folder,{recursive:true});
  let screen='',width=1440;
  const record=(label,kind,result,detail)=>rows.push({width,screen,label,kind,result,detail});
  const q=selector=>page.locator(selector);
  async function visit(name,url){
    screen=name;await page.goto(origin+url);await page.locator('main:visible,#collection:visible').first().waitFor();
    await page.waitForFunction(()=>document.readyState==='complete');
    if(url==='/')await q('#collection').waitFor();
    if(url.includes('home.html'))await q('#overview').waitFor();
    if(url.includes('brief.html'))await q('#pending').filter({hasText:/[0-9]/}).waitFor();
    if(url.includes('settings.html'))await q('#owner-state').filter({hasText:/.+/}).waitFor();
    if(url.includes('space.html'))await q('#docs li').first().waitFor();
    if(url.includes('retention.html'))await q('#active li').first().waitFor();
    if(url.includes('evidence.html'))await q('#blocks li').first().waitFor();
    assert.ok(!await q('#session-veil:visible').count(),'authenticated: '+name);
  }
  async function select(menu){
    const name=await menu.evaluate(e=>e.getAttribute('aria-label')||e.labels?.[0]?.childNodes[0]?.textContent?.trim()||e.id||e.name);
    const options=await menu.locator('option').allTextContents();
    const before=await menu.evaluate(e=>Array.from(e.selectedOptions,o=>o.value));
    if(!await menu.isEnabled()){record(name,'목록','비활성',options);return}
    if(await menu.getAttribute('multiple')!==null){
      const values=await menu.evaluate(e=>Array.from(e.options).slice(0,2).map(o=>o.value));
      if(!values.length){record(name,'다중 선택','빈 상태',[]);return;}
      await menu.selectOption(values);assert.deepEqual(await menu.evaluate(e=>Array.from(e.selectedOptions,o=>o.value)),values);await menu.selectOption(before);
      record(name,'다중 선택','선택 및 복구',options);return;
    }
    if(!options.length){record(name,'목록','빈 상태',options);return}
    await menu.click();assert.ok(await menu.evaluate(e=>e.matches(':open')),'open '+name);
    await page.keyboard.press('Escape');assert.deepEqual(await menu.evaluate(e=>Array.from(e.selectedOptions,o=>o.value)),before);
    record(name,'단일 선택','열기 및 Esc 취소',options);
  }
  async function inspect(root=page){
    for(const summary of await root.locator('summary').all()){
      if(!await summary.isVisible())continue;
      const label=(await summary.innerText()).trim();
      if(await summary.evaluate(s=>s.parentElement.open))await summary.click();
      await summary.click();
      assert.ok(await summary.evaluate(s=>s.parentElement.open));
      record(label,'본문 펼침','열기',null);
    }
    for(const menu of await root.locator('select:visible').all())await select(menu);
    for(const b of await root.locator('button.date-trigger:visible').all()){
      if(!await b.isEnabled())continue;
      const label=await b.getAttribute('aria-label');await b.click();
      const panel=q('.cosmo-picker:popover-open');await panel.waitFor();
      for(const menu of await panel.locator('select').all())await select(menu);
      await panel.locator('button:visible').last().focus();await page.keyboard.press('Escape');
      assert.ok(await b.evaluate(e=>e===document.activeElement));record(label,'날짜·시각','열기, 하위 선택, Esc 복귀',null);
    }
  }
  async function dialog(name,trigger,root=q('#editor')){
    const old=screen;screen+=' / '+name;
    await trigger.click();await root.waitFor();await inspect(root);
    if(name==='직접 추가'){
      const calendar=root.getByRole('button',{name:'확정 날짜 달력 열기'});
      await calendar.click();assert.equal(await calendar.getAttribute('aria-expanded'),'true');
      const cal=q('.date-picker:popover-open');
      await cal.getByRole('spinbutton',{name:'연도'}).fill('2028');
      await cal.getByRole('spinbutton',{name:'연도'}).press('Enter');
      await cal.getByRole('combobox',{name:'월'}).selectOption('1');
      await cal.getByRole('button',{name:'2028-02-29',exact:true}).click();
      assert.equal(await root.locator('input[type=date]').inputValue(),'2028-02-29');
      assert.equal(await calendar.getAttribute('aria-expanded'),'false');
      for(const [name,time] of [['시작','14:07'],['종료','15:39']]){
        const b=root.getByRole('button',{name:name+' 시각 열기'});
        await b.click();const clock=q('.time-picker:popover-open');
        const [h,m]=time.split(':');await clock.getByLabel('시',{exact:true}).selectOption(h);
        await clock.getByLabel('분',{exact:true}).selectOption(m);await clock.getByRole('button',{name:'시각 적용'}).click();
        assert.equal(await root.getByLabel(name,{exact:true}).inputValue(),time);
      }
      record('월·연도·시·분','편집 창','윤년 날짜와 서로 다른 두 시각 선택 후 취소',['2028-02-29','14:07','15:39']);
    }
    const contents=await root.locator('button:visible').allTextContents();
    const close=root.getByRole('button',{name:/^(취소|닫기)$/}).last();
    await close.click();await root.waitFor({state:'hidden'});
    record(name,'검토 창','취소',contents);screen=old;
  }
  async function reviewChoices(){
    // Render the five conditional review panels locally. No send endpoint is reachable.
    await page.route('**/api/v1/assistant/preview',route=>route.fulfill({json:{
      review:'synthetic-ui',max_calls:1,requests:[{model:'UI fixture',instructions:'합성 검토',
        input:[{content:[{text:JSON.stringify({source:'합성'})}]}]}]
    }}));
    await q('#q').fill('Cosmo-A');await q('#q').press('Enter');
    const results=q('#exact button');
    await results.first().waitFor();
    for(const result of (await results.all()).slice(0,2)){
      await result.click();
      if(await q('#return-list').isVisible())await q('#return-list').click();
      if(await q('#add-source').isEnabled())await q('#add-source').click();
    }
    const list=q('#sources');
    const count=await list.locator('option').count();
    assert.ok(count>=2,'two distinct file versions');await select(list);
    await list.selectOption({index:0});await q('#question').fill('합성 검토');await q('#range').fill('1');
    for(const id of ['ask','schedule','summary','classify','background-classify']){
      const b=q('#'+id),review=q('#dispatch-review');
      await b.click();await review.waitFor();await inspect(review);
      assert.match(await q('#dispatch-content').innerText(),/합성 검토/);
      if(id==='schedule')await review.locator('summary').press('Escape');
      else await q('#cancel-review').click();
      await review.waitFor({state:'hidden'});
      assert.ok(await b.evaluate(node=>node===document.activeElement),'return to review trigger '+id);
      record(await b.innerText(),'송신 전 검토','합성 미리보기 열기 및 취소',null);
    }
    await page.unroute('**/api/v1/assistant/preview');
  }
  async function historyChoices(){
    const panel=q('#history-toggle'),trigger=q('#history-toggle > summary');
    if(await panel.evaluate(e=>e.open))await trigger.click();
    const history='**/api/v1/assistant/history';
    let release;
    const ready=new Promise(resolve=>{release=resolve});
    await page.route(history,async route=>{
      await ready;await route.fulfill({status:503,json:{error:'합성 이력 조회 실패'}});
    });
    await trigger.click();
    try{await q('#answers').filter({hasText:'불러오는 중'}).waitFor();}
    finally{release();}
    await q('#answers').filter({hasText:'합성 이력 조회 실패'}).waitFor();
    record('답변 이력','조건부 목록','로딩 및 조회 실패 표시',null);
    await page.unroute(history);await trigger.click();
    const recordId='ui-answer';
    const part={text:'합성 일정',verified_schedules:[{title:'합성 시험'}],citations:[{quote:'합성 인용',version:fixtures.version,generation:1,block:1}]};
    await page.route(history,route=>route.fulfill({json:{records:[{id:recordId,created:'2026-12-01T12:00:00Z',question:'일정 검토',answer:{prompt_revision:'schedule-1',parts:[part]}}]}}));
    await page.route(history+'/'+recordId+'/lens',route=>route.fulfill({json:{proposal:fixtures.proposals[fixtures.version],source:fixtures.version,generation:1,state:'discovered'}}));
    await trigger.click();const button=q('#answers').getByRole('button',{name:/Lens에서 검토/});
    await button.click();await q('#editor[open]').waitFor();
    await q('#editor').getByRole('button',{name:'취소',exact:true}).click();await q('#editor').waitFor({state:'hidden'});
    record('저장된 답변 → Lens에서 검토','합성 이력','기존 제안 열기 및 취소',null);
    await page.unroute(history+'/'+recordId+'/lens');await page.unroute(history);
  }
  async function calendarChoices(date){
    const selected=q('#grid button[aria-pressed=true]');
    await selected.press('Enter');
    assert.ok(await selected.evaluate(b=>b===document.activeElement),'day button should keep keyboard focus');
    await q('#candidates').check();await q('#show-undated').check();
    await dialog('달력의 제안 검토',q('#proposals [data-review]').first());
    record('미승인 제안·날짜 미정','목록','표시 및 편집 취소',null);
    // A pending and a confirmed record on one day, and a pending-only day in the same month.
    await page.route('**/api/v1/planner',async route=>{
      const response=await route.fetch(),data=await response.json();
      const sample=data.proposals.find(p=>p.state==='discovered');
      const empty=q=>!data.items.some(i=>i.fields.date===q);
      const other=Array.from({length:28},(_,i)=>date.slice(0,8)+String(i+1).padStart(2,'0')).find(empty);
      data.proposals=[...data.proposals,...[date,other].map((day,i)=>({...sample,id:'ui-proposal-'+i,draft:{...sample.draft,date:day}}))];
      await route.fulfill({response,json:data});
    });
    await page.reload();await q('#grid button').first().waitFor();await q('#candidates').check();await q('#show-undated').uncheck();
    const both=q('#grid button:has(.confirmed-mark):has(.cand)').first();
    const pending=q('#grid button:has(.cand):not(:has(.confirmed-mark))').first();
    await both.waitFor();await pending.waitFor();
    for(const cell of [both,pending]){
      const label=await cell.getAttribute('aria-label');
      await cell.click();
      const confirmed=await q('#items [data-item]').count();
      const proposals=await q('#proposals [data-proposal]').count();
      assert.ok(label.includes('확정 '+confirmed+' 제안 '+proposals));
      record(label,'월간 표식','상세 목록 건수 일치',[confirmed,proposals]);
    }
    await page.unroute('**/api/v1/planner');
    await page.goto(origin+'/static/calendar.html?day='+date);await q('#grid button').first().waitFor();
    await q('#candidates').uncheck();
    await q('#grid button[aria-label^="'+date+' "]').click();
  }
  async function denseMap(){
    const old=screen;screen+=' / 여러 페이지';
    // Count and pagination fixtures affect only this browser's local GET response.
    await page.route('**/api/v1/map',async route=>{
      const response=await route.fetch(),data=await response.json();
      const sample=data.documents[0];
      data.documents=Array.from({length:65},(_,i)=>({...sample,id:'sample-'+i,title:'합성 '+i,paths:[['합성','자료']],position:[i%8,i%6,0]}));
      data.count=data.documents.length;
      await route.fulfill({response,json:data});
    });
    await page.goto(origin+'/static/space.html?scope=all');
    const count=async id=>q(id+' li').count();
    await q('#docs li').nth(49).waitFor();await q('#more-docs').waitFor();const docs=await count('#docs');assert.equal(docs,50);await q('#more-docs').click();assert.equal(await count('#docs'),65);
    record('자료 더 보기','자료 목록','펼치기',[docs,await count('#docs')]);
    const edges=await count('#edges');await q('#more').click();assert.ok(await count('#edges')>edges);
    await q('#edges button').first().click();await q('#proof').filter({hasText:/.+/}).waitFor();
    record('관계 더 보기·관계 근거','관계 목록','펼치기',[edges,await count('#edges')]);
    await q('#groups button').first().click();await q('#crumbs button').nth(1).waitFor();
    await q('#groups button').first().click();await q('#crumbs button').nth(2).waitFor();
    await q('#crumbs button').first().click();await q('#crumbs button').nth(1).waitFor({state:'detached'});
    record('분류 묶음·경로','하위 목록','두 단계 진입과 복귀',null);
    await page.unroute('**/api/v1/map');screen=old;
  }
  async function seedOffice(){
    await visit('합성 파일 준비','/');
    const bytes=fs.readFileSync(path.join(__dirname,'../../generated/eval-005.docx'));
    await q('#files').setInputFiles({name:'선택기 점검.docx',mimeType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',buffer:bytes});
    const link=q('#collected a[href*="/originals/"]').first();
    await link.waitFor();const version=(await link.getAttribute('href')).split('/').pop();
    await page.waitForFunction(async version=>(await fetch('/api/v1/extractions/'+version+'/1')).ok,version,{timeout:45000});
    return version;
  }
  try{
    await page.route('**/api/v1/assistant/*',route=>{
      const req=route.request();
      if(req.method()==='GET')return route.fallback();
      messages.push('Unexpected assistant write: '+new URL(req.url()).pathname);
      return route.abort();
    });
    const office=await seedOffice();
    const planner=await (await context.request.get(origin+'/api/v1/planner')).json();
    const existing=planner.items.find(i=>i.fields.date&&!i.proposal);
    const date=existing?.fields.date || planner.today;
    if(!existing){
      await page.goto(origin+'/static/calendar.html?day='+date);
      await q('#grid button').first().waitFor();await q('#manual').click();
      await q('#editor').getByLabel('제목').fill('선택 버튼 검증 일정');
      await q('#editor input[type=date]').fill(date);
      await q('#editor').getByRole('button',{name:'저장',exact:true}).click();
      await q('#editor').waitFor({state:'hidden'});await q('#items [data-item]').first().waitFor();
    }
    for(width of [1440,390]){
      await page.setViewportSize({width,height:900});
      for(const [name,url] of Object.entries({'홈':'/static/home.html','자료 추가':'/','검색':'/static/search.html','자료지도':'/static/space.html?scope=all','Lens':'/static/brief.html','달력':'/static/calendar.html?day='+date,'원문':'/static/evidence.html?version='+fixtures.version+'&generation=1','설정':'/static/settings.html','보관':'/static/retention.html','공개 시연':'/static/demo.html'})){
        await visit(name,url);console.log(width,name);
        if(name==='달력')await q('#grid button').first().waitFor();
        if(name==='Lens')await q('#domain-tabs button').first().waitFor({state:'attached'});
        await inspect();
        if(name==='자료 추가')for(const input of await q('input[type=file]').all()){
          const chooser=page.waitForEvent('filechooser');
          await input.click({force:true});await chooser;record(await input.getAttribute('id'),'시스템 파일·폴더 선택','호출 확인, 파일 미제공',null);
        }
        if(name==='검색'){
          const input=q('[name=format]');await input.click();
          const options=await q('.cosmo-picker:popover-open [role=option]').allTextContents();assert.ok(options.includes('pdf'));
          await input.press('Escape');record('파일 형식','추천 목록','열기 및 Esc',options);
          await reviewChoices();await historyChoices();
        }
        if(name==='달력'){
          await calendarChoices(date);
          await dialog('직접 추가',q('#manual'));
          await dialog('기존 일정 편집',q('#items [data-item] button').filter({hasText:'편집'}).first());
        }
        if(name==='Lens'){
          const row=q('#proposals [data-proposal="'+fixtures.proposals[fixtures.undated]+'"]');
          const held=q('#past-proposals [data-proposal="'+fixtures.proposals[fixtures.undated]+'"]');
          await row.getByText('보류',{exact:true}).click();
          if(!await q('#review-history').evaluate(e=>e.open))await q('#review-history > summary').click();
          await held.waitFor();record('보류·거절한 제안','이력','보류 후 열기 및 재검토',await held.locator('button').allTextContents());
          await held.getByText('재검토',{exact:true}).click();await row.waitFor();
          for(const tabs of ['#domain-tabs button']){
            for(const button of await q(tabs+':visible').all()){await button.click();record(await button.innerText(),'탭','목록 전환',null)}
          }
          await visit('Lens','/static/brief.html?view=pending&source='+fixtures.version);
          const review=q('[data-review]:visible').first();
          await review.waitFor();await dialog('제안 검토',review);
        }
        if(name==='원문'){
          await visit('Office 원문','/static/evidence.html?version='+office+'&generation=1');
          await q('#word-copy > summary').click();await q('#word-values').waitFor();
          await q('#word-values [name=old]').fill('GY-005 | Room 1005');await q('#word-values [name=new]').fill('GY-005 | Room 1006');
          await q('#word-values button').click();await q('#word-diff').filter({hasText:'Room 1006'}).waitFor();
          assert.ok(await q('#word-apply').isEnabled());
          record('차이 미리보기','Office 사본','차이 표시 후 저장 취소',await q('#word-diff').innerText());
          await q('#word-cancel').click();assert.ok(!await q('#word-apply').isEnabled());
          record('Office 사본 편집','본문 펼침','열기 및 취소',null);
        }
        if(name==='공개 시연')await dialog('초기화 선택',q('#reset'),q('#confirm'));
        if(name==='설정'){
          for(const section of await q('.settings-sections a').all()){await section.click();record(await section.innerText(),'설정 영역','열기',null)}
        }
        if(name==='자료지도'){
          await q('#full').click();await inspect(q('#stage'));await q('#full').click();record('전체 화면','지도','진입과 복귀',null);
          await q('#display').click();record('목록 보기','지도','자료 목록 열기',await q('#docs li').count());await q('#display').click();
          await denseMap();
        }
        if(name==='보관'){
          const target='[data-target="'+office+'"]';
          await q('#active '+target).getByText('휴지통으로',{exact:true}).click();
          const trashed=q('#trash '+target);
          try{await dialog('삭제 영향 확인',trashed.getByText('삭제 영향 확인'),q('#review'));}
          finally{await trashed.getByText('복원',{exact:true}).click();await q('#active '+target).waitFor();}
        }
      }
      await visit('좁은 화면 내비게이션','/static/home.html');
      record('주요 메뉴','내비게이션','표시된 직접 이동 링크',await q('#intake-nav a:visible').allTextContents());
    }
    const guest=await browser.newContext({viewport:{width,height:900}});
    try{
      const gate=await guest.newPage();await gate.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
      await gate.goto(origin);await gate.locator('#registration summary').click();await gate.locator('#setup').waitFor();
      screen='잠금 화면';record('최초 등록','본문 펼침','별도 게스트에서 열기',null);
    }finally{await guest.close();}
    screen='구독 콜백';
    await page.goto(origin+'/auth/callback?state=test&state=duplicate');await q('#retry').waitFor();
    record('콜백 오류','이동 링크','선택 목록 없음',await q('main a').allTextContents());
    assert.deepEqual(external,[]);assert.deepEqual(messages,[]);
    assert.ok(!writes.some(u=>/proposals\/.*\/approve|assistant\/(ask|summary|classify)|permissions|\/purge/.test(u)),JSON.stringify(writes));
    fs.writeFileSync(path.join(folder,'choice-controls.json'),JSON.stringify({rows,writes,messages,external},null,2)+'\n');
    console.log(rows.length+' control observations');
  }finally{
    await browser.close();
  }
})().catch(e=>{console.error(e);process.exitCode=1});
