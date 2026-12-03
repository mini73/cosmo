const {chromium}=require("playwright"),fs=require("node:fs"),assert=require("node:assert/strict"),crypto=require("node:crypto");
(async()=>{
 const profile=process.argv[2],base="http://127.0.0.1:8765",b=await chromium.launch({channel:"chrome",headless:true});
 try{
 const p=await b.newPage({viewport:{width:1100,height:840}}),errors=[],remote=[];p.on("pageerror",e=>errors.push(String(e)));p.on("request",r=>{if(new URL(r.url()).origin!==base)remote.push(r.url());});
 await p.clock.setFixedTime(new Date("2026-11-25T07:00:00Z"));
 if(profile==="b")await p.route("**/static/base.css",async route=>{const r=await route.fetch();await route.fulfill({response:r,body:await r.text()+"\n"+fs.readFileSync("probes/alternate.css","utf8")});});
 await p.goto(base);await p.locator("#unlock input").fill(fs.readFileSync("runtime/part2-test-password","utf8"));await p.getByRole("button",{name:"잠금 해제",exact:true}).click();
 const title=process.env.GYEOL_REGRESSION_TITLE||"G4 고정 합성 과제";
 const file=title+".txt",raw=Buffer.from(title+"\n제출 마감 2026-12-04\n- 검토");await p.getByText("처리 후 이 자료에서 로컬 비서 제안 찾기").check();await p.getByLabel("파일 선택",{exact:true}).setInputFiles({name:file,mimeType:"text/plain",buffer:raw});
 await p.getByText(file+" 저장 완료").waitFor();const original=await p.getByRole("link",{name:file+" · 원본 열기"}).getAttribute("href");
 const bytes=await (await p.request.get(base+original)).body();assert.deepEqual(bytes,raw);
 await p.getByRole("link",{name:"자료 검색"}).click();await p.getByRole("button",{name:"WPA2 검색"}).click();const lecture=p.getByRole("button",{name:"U001 lecture.pdf",exact:true}).first();await lecture.click();assert.equal(await p.locator("#exact li").count(),3);
 await p.locator("#open").focus();await p.keyboard.press("Enter");await p.waitForURL(/#block-2/);const block=await p.locator("#block-2").innerText();assert.match(block,/page 2/);await p.locator("#back-search").click();await p.locator("#preview:not([hidden])").waitFor();assert.equal(await p.locator("#q").inputValue(),"WPA2");
 await p.goto(base+"/static/space.html");await p.locator("#counts").getByText(/전체/).waitFor();await p.getByRole("link",{name:"개인비서"}).click();
 const row=p.locator("#proposals .entry").filter({hasText:title});await row.getByRole("button",{name:"검토",exact:true}).click();
 await p.keyboard.press("Escape");await row.getByRole("button",{name:"검토",exact:true}).click();
 const before=await (await p.request.get(base+"/api/v1/planner")).json(),prop=before.proposals.find(v=>v.version===original.split("/").at(-1));assert(prop);assert.equal(before.today,"2026-11-25");assert.equal(before.items.filter(i=>i.proposal===prop.id).length,0);
 await p.getByLabel("확정 날짜").fill("2026-12-05");await p.getByRole("button",{name:"승인하여 등록"}).click();await p.locator("#items .entry").filter({hasText:title}).waitFor();
 const after=await (await p.request.get(base+"/api/v1/planner")).json(),items=after.items.filter(i=>i.proposal===prop.id);assert.equal(items.length,1);assert.equal(items[0].fields.date,"2026-12-05");assert.equal(prop.facts.source_date,"2026-12-04");
 const csrf=(await (await p.request.get(base+"/api/v1/status")).json()).csrf;
 const retry=await p.request.post(base+"/api/v1/planner/proposals/"+prop.id+"/approve",{headers:{Origin:base,"X-CSRF-Token":csrf},data:{revision:prop.revision,key:crypto.randomUUID(),fields:items[0].fields}});
 assert.equal((await retry.json()).item,items[0].id);
 await p.getByRole("link",{name:"일정",exact:true}).click();await p.locator("#month").getByText(/한국 시간/).waitFor();await p.goto(base+"/static/retention.html");await p.getByRole("link",{name:"격리 시연 프로필"}).click();
 await p.getByRole("button",{name:"예시 3건 넣기"}).click();await p.getByLabel("규칙 기반 모의 AI").check();await p.locator("#records").getByText(/규칙 분류 · 공부/).waitFor();await p.getByLabel("지도 시험 점").selectOption("1000");await p.locator("#map-state").getByText(/1000점/).waitFor();await p.getByLabel("지도 시험 점").selectOption("100");await p.getByLabel("모의 3D 실패").check();await p.reload();assert.equal(await p.locator("#records li").count(),3);
 for(const choice of ["취소","Escape","초기화"]){await p.getByRole("button",{name:"시연 자료 초기화"}).click();if(choice==="Escape")await p.keyboard.press(choice);else await p.locator("dialog").getByRole("button",{name:choice,exact:true}).click();await p.waitForFunction(n=>document.querySelectorAll("#records li").length===n,choice==="초기화"?0:3);}
 const last=await (await p.request.get(base+"/api/v1/planner")).json();assert.deepEqual(last.items,after.items);
 assert.deepEqual(remote,[]);assert.deepEqual(errors,[]);fs.writeFileSync("runtime/"+(process.env.GYEOL_REGRESSION_TITLE?"g5":"g4")+"-design-"+profile+".json",JSON.stringify({item:items[0].id,proposal:prop.id,sha:crypto.createHash("sha256").update(bytes).digest("hex"),block,date:items[0].fields.date,source:prop.facts.source_date}));console.log(profile,"seven screens + demo, approval + retry, original and position passed");
 }finally{await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
