const {chromium}=require("playwright"),assert=require("node:assert/strict"),fs=require("node:fs");
(async()=>{
 const browser=await chromium.launch({channel:"chrome",headless:true});
 try{
 const p=await browser.newPage({viewport:{width:390,height:844}}),remote=[],errors=[];p.on("pageerror",e=>errors.push(String(e)));p.on("request",r=>{if(new URL(r.url()).hostname!=="127.0.0.1")remote.push(r.url());});
 await p.goto("http://127.0.0.1:8765/");await p.locator("#unlock input").fill(fs.readFileSync("runtime/part2-test-password","utf8"));await p.locator("#unlock button[type=submit]").click();
 await p.getByRole("link",{name:"개인비서"}).click();await p.locator("#summary").getByText(/확정/).waitFor();
 for(const d of ["공부","업무","개인","과제"])await p.locator("#domain").selectOption(d);
 const file="브라우저 합성 과제 "+Date.now()+".txt";
 await p.goto("http://127.0.0.1:8765/");await p.locator("#planner-permit").check();await p.locator("#files").setInputFiles({name:file,mimeType:"text/plain",buffer:Buffer.from("브라우저 과제 "+file+"\n제출 마감 2026-12-04")});
 await p.locator("#collect-status").getByText(/저장 완료/).waitFor();
 await p.getByRole("link",{name:"개인비서"}).click();const row=p.locator("#proposals .entry").filter({hasText:file});
 for(let i=0;i<20 && !await row.count();i++){await p.waitForTimeout(500);await p.reload();await p.locator("#summary").getByText(/확정/).waitFor();}
 const inspect=row.getByRole("button",{name:"검토",exact:true});
 await p.locator("#source").selectOption({label:file});await p.locator("#starters").getByRole("button",{name:/이해/}).click();await p.getByRole("button",{name:"질문하기"}).click();await p.locator("#messages").getByText(/원문에서 요구한 행동/).first().waitFor();
 await inspect.click();await p.keyboard.press("Escape");await inspect.click();await p.getByRole("button",{name:"닫기",exact:true}).click();
 await inspect.click();await p.getByLabel("확정 날짜").fill("2026-12-05");await p.getByRole("button",{name:"승인하여 등록"}).click();
 await p.locator("#items .entry").filter({hasText:file}).waitFor();await p.getByRole("link",{name:"일정",exact:true}).click();
 const desired="2026-12";await p.locator("#month").getByText(/한국 시간/).waitFor();
 for(let i=0;i<36;i++){let current=(await p.locator("#month").innerText()).slice(0,7);if(current===desired)break;await p.locator(current<desired?"#next":"#prev").click();}
 await p.getByRole("button",{name:/^2026-12-05 확정/}).click();
 const item=p.locator("#items .entry").filter({hasText:file});await item.getByRole("link").click();await p.waitForURL(/evidence.*#block-/);
 await p.getByRole("link",{name:"일정으로 돌아가기"}).click();await item.waitFor();assert.equal(await p.locator("#selected").innerText(),"2026-12-05");
 await item.getByRole("button",{name:"편집"}).click();await p.getByLabel("항목 완료").check();await p.getByRole("button",{name:"날짜 비우기"}).click();await p.getByRole("button",{name:"저장",exact:true}).click();
 await p.locator("#undated .entry").filter({hasText:file}).getByText(/완료/).waitFor();await p.locator("#show-undated").uncheck();assert(await p.locator("#undated-section").isHidden());await p.locator("#show-undated").check();await p.reload();
 await p.locator("#undated .entry").filter({hasText:file}).waitFor();await p.getByRole("link",{name:"개인비서"}).click();
 assert.match(await p.locator("#items .entry").filter({hasText:file}).innerText(),/완료.*날짜 미정/);await p.getByRole("link",{name:"일정",exact:true}).click();
 const title="브라우저 회의 "+Date.now();const today=p.locator("#selected");await today.getByText(/20/).waitFor();
 async function manual(name,end){await p.locator("#manual").click();await p.getByLabel("제목",{exact:true}).fill(name);await p.locator("dialog").getByLabel("유형").selectOption("event");await p.getByLabel("시작",{exact:true}).fill("09:00");await p.getByLabel("종료",{exact:true}).fill(end);await p.getByRole("button",{name:"저장",exact:true}).click();}
 await manual(title,"08:00");await p.locator("dialog [role=alert]").getByText(/종료/).waitFor();await p.getByLabel("종료",{exact:true}).fill("09:30");await p.getByRole("button",{name:"저장",exact:true}).click();
 await p.locator("#items").getByText(title,{exact:false}).waitFor();const second=title+" 겹침";
 await manual(second,"09:20");await p.getByRole("button",{name:"겹쳐도 추가"}).click();
 for(const t of [second,title]){await p.locator("#items .entry").filter({hasText:t}).first().getByRole("button",{name:"편집"}).click();await p.getByRole("button",{name:"직접 항목 삭제"}).click();await p.getByRole("button",{name:"일정 삭제",exact:true}).click();await p.locator("dialog").waitFor({state:"hidden"});}
 assert.deepEqual(remote,[]);assert.deepEqual(errors,[]);
 console.log("narrow Chrome: intake consent, review close and Esc, date change and approval, calendar selection, evidence return, undated completion across both views; 0 remote requests");
 }finally{await browser.close();}
})().catch(e=>{console.error(String(e));process.exitCode=1;});
