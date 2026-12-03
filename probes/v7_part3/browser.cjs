const assert = require("node:assert/strict");
const {chromium} = require("playwright");
const base="http://127.0.0.1:"+process.env.TRIAL_PORT;
assert(process.env.TRIAL_PORT && process.env.TRIAL_PORT!=="8765" && process.env.TRIAL_OWNER_PASSWORD);
const home=base+"/static/home.html";
const waitText=(p,id,text)=>p.waitForFunction(([id,text])=>document.querySelector(id)?.textContent.includes(text),[id,text]);
const badge=(p,n)=>p.waitForFunction(n=>document.querySelector("#pending-badge")?.textContent===String(n),n);
(async()=>{
  const browser=await chromium.launch({channel:"chrome"});
  try{
    const c=await browser.newContext({viewport:{width:1440,height:900},timezoneId:"Asia/Seoul"});
    const outside=[];
    await c.route("**/*",r=>{
      if(new URL(r.request().url()).origin===base)return r.continue();
      outside.push(r.request().url());return r.abort();
    });
    const p=await c.newPage();p.setDefaultTimeout(7000);
    await p.goto(base);await p.locator("#unlock").waitFor();assert(await p.locator("#pending-badge").isHidden());
    await p.locator("#owner-password").fill(process.env.TRIAL_OWNER_PASSWORD);await p.locator("#unlock button[type=submit]").click();
    await p.waitForURL(home);await badge(p,1);
    await waitText(p,"#report","관계 수 · 집계 준비 중");
    const calculated=p.waitForResponse(r=>r.url().endsWith("/api/v1/map/relations") && r.ok());
    await p.getByRole("link",{name:"지도에서 보기",exact:true}).click();
    await calculated;assert.equal(await p.locator("#scope").inputValue(),"all");
    await p.goBack();await waitText(p,"#report","관계 수 · 3건");
    for(const label of ["자료 수 · 3건","이번 주 새 자료 · 2건","연구, 학교"])assert((await p.locator("#report").innerText()).includes(label));
    await waitText(p,"#today","일정 · 08:00–08:30 · 오전 일정");
    await waitText(p,"#deadline-in","오늘 마감");
    const settings=await c.newPage();
    async function checkContrast(){
      const result=await settings.evaluate(()=>{
        const failures=[];
        let measured=0;
        const channels=color=>color.match(/[\d.]+/g).map(Number);
        function blend(top,base){
          const opacity=top[3]??1;
          return base.map((v,i)=>top[i]*opacity+v*(1-opacity));
        }
        function luminance(rgb){
          const [r,g,b]=rgb.map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);
          return .2126*r+.7152*g+.0722*b;
        }
        for(const el of document.querySelectorAll("main *,nav *")){
          if(!el.checkVisibility() || el.matches(":disabled, option") || el.closest("svg") ||
             ![...el.childNodes].some(n=>n.nodeType===3 && n.textContent.trim()) || !el.getBoundingClientRect().width)continue;
          const layers=[];
          for(let n=el;n;n=n.parentElement)layers.unshift(channels(getComputedStyle(n).backgroundColor));
          const bg=layers.reduce((under,over)=>blend(over,under),[255,255,255]);
          const style=getComputedStyle(el),x=luminance(blend(channels(style.color),bg)),y=luminance(bg);
          const ratio=(Math.max(x,y)+.05)/(Math.min(x,y)+.05);
          const size=parseFloat(style.fontSize);
          const min=size>=24 || (size>=18.67 && Number(style.fontWeight)>=700)?3:4.5;
          measured++;
          if(ratio<min)failures.push([el.id||el.textContent.trim().slice(0,25),ratio.toFixed(2)]);
        }
        return {failures,measured};
      });
      assert.ok(result.measured>0);
      assert.deepEqual(result.failures,[],settings.url());
    }
    const pageErrors=[];
    settings.on("pageerror",e=>pageErrors.push(e.message));
    settings.on("console",m=>{if(m.type()==="error")pageErrors.push(m.text());});
    await settings.goto(base+"/static/settings.html");
    await settings.locator("#document-permissions summary").click();
    await settings.locator("#permission-documents a").first().waitFor();
    for(const width of [390,1440]){
      for(const [page,selector] of [[p,"#today, #undated-list, #report, #pending-title, #space-groups"],[settings,"#permission-documents"]]){
        await page.setViewportSize({width,height:900});
        for(const list of await page.locator(selector).all()){
          assert.ok(await list.evaluate(e=>e.children.length>0 && getComputedStyle(e).listStyleType==="none" &&
            getComputedStyle(e.firstElementChild).display==="flex" && e.getBoundingClientRect().right<=innerWidth),await list.getAttribute("id"));
        }
      }
    }
    await settings.locator("#permission-documents a").first().click();
    await settings.waitForURL("**/static/evidence.html?*#permission");
    for(const width of [1440,390]){
      await settings.setViewportSize({width,height:900});
      for(const route of ["brief","calendar","retention","search","settings","home"]){
        await settings.goto(base+"/static/"+route+".html");
        await badge(settings,1);
        assert.equal(await settings.locator("#pending-badge").getAttribute("aria-label"),"검토 대기 1건");
        assert.equal(await settings.locator(".side .session-tools").isHidden(),width===390);
        assert.ok(await settings.locator("#lock").isVisible());
        if(route==="brief"){
          assert.ok(await settings.getByRole("heading",{name:"Lens 비서",exact:true}).isVisible());
          assert.ok(await settings.locator("h1 svg.lens").isVisible());
          assert.ok(await settings.getByRole("heading",{name:/Lens 제안/}).isVisible());
          await waitText(settings,"#pending","1");
          const stats=settings.locator(".lens-stats");
          assert.equal(await stats.evaluate(e=>getComputedStyle(e).gridTemplateColumns.split(" ").length),3);
          assert.equal(await stats.locator(".stat-pending span").innerText(),"검토 대기");
          assert.equal(await stats.locator("#pending").innerText(),"1");
          await waitText(settings,"#analysis-state","전송");
          await settings.locator("#local-tools > summary").click();
          const analysis=settings.getByRole("link",{name:"분석 및 전송 설정",exact:true});
          assert.equal(await analysis.getAttribute("href"),"/static/search.html#analysis");
          assert.ok((await analysis.boundingBox()).height>=44);
        }else if(route==="calendar"){
          await settings.locator("#candidates").check();
          await waitText(settings,"#candidate-section","승인 전에는 일정에 없음");
        }else if(route==="retention"){
          await waitText(settings,"#trash","휴지통이 비어 있습니다.");
        }else if(route==="search"){
          const grid=settings.locator(".search-layout");
          assert.equal(await grid.evaluate(e=>getComputedStyle(e).gridTemplateColumns.split(" ").length),1);
        }else if(route==="settings"){
          await waitText(settings,"#inference-detail","전송");
          assert.ok((await settings.locator("#document-permissions summary").boundingBox()).height>=44);
          for(const tag of await settings.locator(".set-row .tag").all())assert.ok((await tag.boundingBox()).height<=32);
        }
        await checkContrast();
        if(route==="search"){
          await settings.locator("#q").fill("preface");
          await settings.locator("#find button[type=submit]").click();
          await settings.locator("#exact button").first().click();
          await settings.locator("#preview").waitFor();
          assert.equal(await settings.locator(".search-layout").evaluate(e=>getComputedStyle(e).gridTemplateColumns.split(" ").length),width===390?1:2);
          await checkContrast();
        }
        const violations=await settings.evaluate(()=>{
          const result=[];
          for(const el of document.querySelectorAll("main *,nav *")){
            if(!el.checkVisibility() || el.closest("svg"))continue;
            const box=el.getBoundingClientRect();
            if(!box.width || !box.height)continue;
            const style=getComputedStyle(el);
            if(el.matches("a,button,summary,select,input:not([type=checkbox])") && box.height<43.99){
              let rowTarget=false;
              if(el.matches(".results li button")){
                // The result button's pseudo-element covers the row. Verify its physical target.
                el.parentElement.scrollIntoView({block:"center",behavior:"instant"});
                const row=el.parentElement.getBoundingClientRect();
                const x=row.x+row.width/2,y=row.y+row.height/2;
                rowTarget=row.height>=44 && row.width>=44 && [[x-21,y-21],[x+21,y-21],[x-21,y+21],[x+21,y+21]]
                  .every(([px,py])=>document.elementFromPoint(px,py)?.closest("button")===el);
              }
              if(!rowTarget)result.push([el.id||el.textContent.trim().slice(0,18),"height",box.height]);
            }
            if([...el.childNodes].some(n=>n.nodeType===3 && n.textContent.trim()) && parseFloat(style.fontSize)<12)
              result.push([el.id||el.tagName,"font",style.fontSize]);
          }
          return result;
        });
        assert.deepEqual(violations,[],route+" control and font sizes at "+width);
        assert.ok(await settings.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),route+" overflow "+width);
      }
    }
    assert.deepEqual(pageErrors,[]);
    await settings.close();
    console.log("PASS home lists and settings permission links at 390px and 1440px");
    await p.locator(".tile-detail:has(#undated-list) > summary").click();
    const undated=p.locator("#undated-list li").filter({hasText:"출처 있는 미정"});
    await undated.getByRole("link").click();await p.locator("#block-3").waitFor();
    assert.match(await p.locator('#block-3[aria-current="location"]').innerText(),/블록 3 · 2\s*쪽/);
    const firstDoc = new URL(p.url()).searchParams.get("version");
    await p.locator("#doc-context summary").click();
    const quote = p.locator("#doc-summaries").getByRole("link", {name:"PRIVATE preface",exact:true});
    await quote.click();
    const citationURL = new URL(p.url());
    assert.notEqual(citationURL.searchParams.get("version"),firstDoc);
    assert.equal(citationURL.searchParams.get("generation"),"3");
    assert.equal(citationURL.hash,"#block-2");
    await p.locator('#block-2[aria-current="location"]').waitFor();
    assert.equal(await p.locator("#block-2 p").textContent(),"PRIVATE preface");
    assert.equal(await p.locator('#page-index [aria-current="page"]').textContent(),"1쪽");
    await waitText(p,"h1","원문 위치");await waitText(p,"#source-name","자료 B.pdf");
    console.log("PASS saved summary in A opens B, generation 3, block 2 on page 1");
    await p.goBack();
    await p.goBack();
    if(!await p.locator("#undated-list").isVisible())await p.locator(".tile-detail:has(#undated-list) > summary").click();
    await waitText(p,"#undated-list","직접 미정");
    assert.equal(await p.locator("#undated-list li").filter({hasText:"직접 미정"}).getByRole("link").count(),0);
    assert.match(await p.locator("#undated-list li").filter({hasText:"근거 손실"}).innerText(),/위치 확인 필요/);
    for(const [link,target,selector] of [["지도에서 보기","space","#counts"],["지도 열기","space","#counts"],["일정에서 날짜 정하기","calendar","#undated-section"],["일정에서 보기","calendar","#selected"]]){
      await p.getByRole("link",{name:link,exact:true}).click();
      assert.equal(new URL(p.url()).pathname,"/static/"+target+".html");await p.locator(selector).waitFor();
      if(link==="일정에서 보기")assert.equal(new URL(p.url()).searchParams.get("day"),"2026-12-04");
      await p.goBack();await p.locator("#overview:visible").waitFor();
    }
    await p.goto(base+"/static/brief.html");
    await p.locator("#review-history summary").click();
    await p.locator("#past-proposals .entry").filter({hasText:"보류 자료"}).getByRole("button",{name:"재검토"}).click();
    await badge(p,2);
    await p.goto(home);await waitText(p,"#pending","2건");
    assert.equal(await p.locator("#pending-title li").count(),2);
    await p.locator("#review-link").click();assert(new URL(p.url()).searchParams.get("view")==="pending");
    await p.locator("#proposals .entry").nth(1).waitFor();
    assert.equal(await p.locator("#proposals .entry").count(),2);
    await p.locator("#proposals .entry").filter({hasText:"보류 자료"}).getByRole("button",{name:"검토",exact:true}).click();
    await p.getByRole("button",{name:"승인하여 등록"}).click();await badge(p,1);
    await p.goBack();await waitText(p,"#pending","1건");assert.equal(await p.locator("#pending-title li").count(),1);
    for(const path of ["/","/static/brief.html","/static/calendar.html","/static/evidence.html","/static/retention.html","/static/search.html","/static/settings.html","/static/space.html","/static/home.html"]){
      await p.goto(base+path);await badge(p,1);await waitText(p,"#rail-lens","호출 차단");
    }
    for(const path of ["/static/demo.html","/static/subscription-callback.html"]){
      await p.goto(base+path);assert(await p.locator("#pending-badge").isHidden());
    }
    await p.goto(home);await p.locator("#overview:visible").waitFor();
    const navURL="**/api/v1/navigation";
    await p.route(navURL,r=>r.fulfill({status:503,json:{}}));await p.evaluate(()=>dispatchEvent(new Event("focus")));
    await waitText(p,"#rail-owner-state","상태 확인 필요");assert.equal(await p.locator("#pending-badge").textContent(),"");
    await p.unroute(navURL);await p.evaluate(()=>dispatchEvent(new Event("focus")));await badge(p,1);

    const endpoint="**/api/v1/home/overview";
    const original=(await(await c.request.get(base+"/api/v1/home/overview")).json());
    const broken=structuredClone(original);delete broken.cards.relations;broken.errors=["relations"];
    await p.route(endpoint,r=>r.fulfill({json:broken}));await p.evaluate(()=>dispatchEvent(new Event("focus")));
    await waitText(p,"#report","관계 수 · 불러오기 실패");await waitText(p,"#report","자료 수 · 3건");
    await p.unroute(endpoint);assert.equal(await p.locator("#overview .actions button").count(),1);
    await p.getByRole("button",{name:"이번 주 리포트 다시 시도"}).click();await waitText(p,"#report","관계 수 · 3건");
    let release,seen;
    const gate=new Promise(r=>release=r),intercepted=new Promise(r=>seen=r);let first=true;
    await p.route(endpoint,async r=>{
      if(!first)return r.continue();
      first=false;seen();await gate;
      const stale=structuredClone(original);stale.cards.collection.total=999;
      await r.fulfill({json:stale});
    });
    await p.evaluate(()=>dispatchEvent(new Event("focus")));await intercepted;
    const latest=p.waitForResponse(r=>r.url().endsWith("/home/overview"));
    await p.evaluate(()=>dispatchEvent(new Event("focus")));await latest;
    release();await p.unrouteAll({behavior:"wait"});await p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
    assert(!(await p.locator("#report").innerText()).includes("999"));
    await p.setViewportSize({width:390,height:844});await waitText(p,"#report","자료 수 · 3건");
    assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    // Hold a real in-flight read. Lock in another tab before that response can paint.
    await p.goto(base+"/static/search.html");await badge(p,1);await p.goto(home);await waitText(p,"#report","자료 수 · 3건");
    const other=await c.newPage();await other.goto(base+"/static/calendar.html");await badge(other,1);
    let unblock,started;
    const hold=new Promise(r=>unblock=r),reading=new Promise(r=>started=r);
    await p.route(endpoint,async r=>{
      const real=await r.fetch();started();await hold;
      await r.fulfill({response:real}).catch(()=>{});
    });
    await p.bringToFront();await p.evaluate(()=>dispatchEvent(new Event("focus")));await reading;
    await other.locator("#lock").click();await p.waitForURL(base+"/");
    unblock();await p.locator("#unlock:visible").waitFor();assert(await p.locator("#collection").isHidden());
    await p.goBack();await p.waitForURL(base+"/");assert(await p.locator("#pending-badge").isHidden());
    assert.deepEqual(outside,[]);
    console.log("PASS six home cards, both map buttons, original evidence and calendar links, approval 2→1, nine protected menus, public views, partial retry, stale response, narrow layout and lock across tabs");
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
