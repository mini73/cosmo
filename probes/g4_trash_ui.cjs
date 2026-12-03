const {chromium}=require("playwright"),fs=require("node:fs"),assert=require("node:assert/strict");
(async()=>{const b=await chromium.launch({channel:"chrome",headless:true});try{
 const p=await b.newPage();await p.goto("http://127.0.0.1:8765/");await p.locator("#unlock input").fill(fs.readFileSync("runtime/part2-test-password","utf8"));await p.locator("#unlock button[type=submit]").click();await p.getByRole("link",{name:"보관 관리"}).waitFor();
 const title="G4 보관 화면 "+Date.now()+".txt";await p.getByLabel("파일 선택",{exact:true}).setInputFiles({name:title,mimeType:"text/plain",buffer:Buffer.from(title)});await p.getByText(title+" 저장 완료").waitFor();
 const url=await p.getByRole("link",{name:title+" · 원본 열기"}).getAttribute("href");
 await p.getByRole("link",{name:"보관 관리"}).click();const active=p.locator("#active li").filter({hasText:title}),trash=p.locator("#trash li").filter({hasText:title});
 await active.getByRole("button",{name:"휴지통으로"}).click();await trash.waitFor();assert.equal((await p.request.get("http://127.0.0.1:8765"+url)).status(),404);
 await trash.getByRole("button",{name:"복원"}).click();await active.waitFor();assert.equal((await p.request.get("http://127.0.0.1:8765"+url)).status(),200);
 await active.getByRole("button",{name:"휴지통으로"}).click();await trash.getByRole("button",{name:"삭제 영향 확인"}).click();assert.equal(await p.locator("dialog button:focus").innerText(),"취소");await p.keyboard.press("Escape");
 await trash.getByRole("button",{name:"삭제 영향 확인"}).click();await p.locator("dialog").getByRole("button",{name:"영구 삭제",exact:true}).click();
 const job=p.locator("#jobs li").filter({hasText:url.split("/").at(-1)});await job.waitFor();
 for(let i=0;i<15&&!((await job.innerText()).includes("완료"));i++){await p.waitForTimeout(400);await p.getByRole("button",{name:"상태 새로고침"}).click();}
 assert.match(await job.innerText(),/완료/);await p.getByRole("button",{name:"로컬 백업 만들기"}).click();await p.getByRole("status").getByText(/검증된 복구점/).waitFor();
 console.log("Chrome trash, same-ID restore, Esc and explicit erase, completed job and verified manual recovery point passed");
 }finally{await b.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
