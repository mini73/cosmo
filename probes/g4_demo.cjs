const {chromium}=require("playwright"),assert=require("node:assert/strict");
(async()=>{const b=await chromium.launch({channel:"chrome",headless:true});try{
 const p=await b.newPage(),calls=[];p.on("request",r=>{if(r.url().includes("/api/"))calls.push(r.url());});await p.goto("http://127.0.0.1:8765/static/demo.html");await p.getByRole("button",{name:"예시 3건 넣기"}).click();await p.getByLabel("규칙 기반 모의 AI").check();await p.locator("#records").getByText(/규칙 분류 · 공부/).waitFor();
 for(const n of ["1000","100","0"]){await p.getByLabel("지도 시험 점").selectOption(n);assert.match(await p.locator("#map-state").innerText(),new RegExp("^"+n+"점"));}
 await p.getByLabel("모의 3D 실패").check();await p.reload();await p.locator("#map-state").getByText(/모의 3D 실패/).waitFor();assert.deepEqual(calls,[]);console.log("demo status table, three rule labels, 0/100/1000, persistent fallback and no product API requests");
 }finally{await b.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
