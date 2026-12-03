const {chromium}=require("playwright");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const root=process.argv[2],base=process.argv[3];
if(new URL(base).hostname!=="127.0.0.1" || new URL(base).port==="8765") throw Error("Trial origin required");
const f=JSON.parse(fs.readFileSync(root+"/seed.json","utf8"));
const cookie=fs.readFileSync(root+"/session","utf8").trim();
async function query(p,value){
  await p.goto("about:blank");
  await p.goto(base+"/static/search.html");
  await p.locator("#q").fill(value);
  await p.locator("#find summary").first().click();
  const response=p.waitForResponse(r=>r.url().includes("/api/v1/search?") && new URL(r.url()).searchParams.get("start"));
  await p.locator("#period").selectOption("7");
  await response;
  await p.waitForFunction(()=>document.querySelector("#similar-count").textContent.includes("후보"));
}
async function roundTrip(p,word){
  await query(p,word);
  await p.locator("#related summary").click();
  const rows=p.locator("#similar button");
  assert(await rows.count()>3);
  const row=rows.last();
  await row.scrollIntoViewIfNeeded();
  const before=await p.evaluate(()=>({y:scrollY,dates:[...document.querySelectorAll("input[type=date]")].map(n=>n.value)}));
  const key=await row.getAttribute("data-key");
  await row.click();
  const href=await p.locator("#open").getAttribute("href");
  assert.match(href,/#block-\d+/);
  await p.locator("#open").click();await p.locator(new URL(href,base).hash).waitFor();
  await p.locator("#back-search").click();
  await p.waitForFunction(k=>document.querySelector("#similar [aria-pressed=true]")?.dataset.key===k,key);
  assert.equal(await p.locator("#exact [aria-pressed=true]").count(),0);
  assert.equal(await p.locator("#period").inputValue(),"7");
  assert.equal(await p.locator("#q").inputValue(),word);
  const after=await p.evaluate(()=>({y:scrollY,dates:[...document.querySelectorAll("input[type=date]")].map(n=>n.value)}));
  assert.deepEqual(before.dates,after.dates);assert(Math.abs(before.y-after.y)<=1,JSON.stringify({before,after}));
  console.log("검색 왕복",word,await rows.count(),before.y,after.y,href.split("#")[1]);
}
async function search(p,c,width){
  const get=async(q,params={})=>(await c.request.get(base+"/api/v1/search",{params:{q,...params}})).json();
  const res=await get("cosmoprobefile"),file=res.results.find(r=>r.source===f.file),link=res.results.find(r=>r.source===f.link);
  assert.equal(file.document,f.doc);assert.equal(file.original_version,f.file);assert.equal(file.extraction_generation,7);
  assert.equal(file.stored_at,f.file_date);assert.equal(file.status,"ready");assert.equal(file.provenance,"동명.pdf");
  assert.equal(link.stored_at,f.link_date);assert.equal(link.copy_revision,f.rev);assert.equal(link.provenance,f.url);assert.equal(link.original_version,null);
  const old=(await get("cosmoprobeold",{history:"1"})).results[0];assert.equal(old.document,f.doc);assert.equal(old.original_version,f.old);assert.equal(old.stored_at,f.old_date);
  await roundTrip(p,"classroom lecture");
  await query(p,"cosmoprobefile");
  for(const [data,expect] of [[link,"수집 사본 "+f.rev],[file,"원본 버전 "+f.file]]){
    const button=p.locator("#exact button").filter({hasText:data.title});
    assert((await button.locator("..").innerText()).includes(expect));await button.click();
    const meta=await p.locator("#result-meta").innerText();assert(meta.includes(expect) && meta.includes(data.provenance) && meta.includes("저장일"));
    assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    if(data.origin==="link"){
      const [dl]=await Promise.all([p.waitForEvent("download"),p.locator("#open").click()]);
      assert.equal(fs.readFileSync(await dl.path(),"utf8"),"local synthetic snapshot");
      if(width===390)await p.locator("#return-list").click();
    }
  }
  await p.locator("#open-map").click();
  await p.locator("#selection-open:visible").waitFor();
  assert.equal(new URL(p.url()).searchParams.get("document"),f.doc);
  assert.equal(await p.locator("#docs [aria-current] [data-open]").getAttribute("data-open"),f.doc);
  await query(p,"cosmoprobeother");
  await p.locator("#exact button").first().click();assert.match(await p.locator("#result-meta").innerText(),/일부 추출/);
  await p.locator("#open").click();await p.locator("#block-2").waitFor();
  const overlap={...file,block:3,anchor:{page:2},snippet:"발표 자료 제출은 12월 4일까지."};
  await p.route("**/api/v1/search?*",r=>r.fulfill({json:{query:"중복",terms:["중복"],results:[file],similar:[...res.similar,overlap]}}));
  await roundTrip(p,"중복");
  await p.unroute("**/api/v1/search?*");
}
async function lens(p,c){
  await p.goto(base+"/static/brief.html");
  const card=p.locator("#proposals .entry").filter({hasText:"실습 과제 file"}).first();
  await card.getByRole("button",{name:"검토",exact:true}).click();
  const modal=p.locator("dialog[open]");
  await modal.getByText("제안 내용 편집",{exact:true}).click();
  await modal.getByLabel("제목").fill("저장 전 합성 초안");
  await modal.getByLabel("확정 날짜").fill("2027-12-04");
  const [e]=await Promise.all([c.waitForEvent("page"),modal.getByRole("link",{name:/원문 근거/}).first().click()]);
  await e.locator("#block-3").waitFor();assert.equal(new URL(e.url()).hash,"#block-3");
  assert.match(await e.locator("#block-3").innerText(),/12월 4일/);
  assert.match(await modal.innerText(),/2쪽 · 블록 3/);
  const done=e.waitForEvent("close");await e.getByText("검토로 돌아가기",{exact:true}).click();await done;
  assert.equal(await modal.getByLabel("제목").inputValue(),"저장 전 합성 초안");
  assert.equal(await modal.getByLabel("확정 날짜").inputValue(),"2027-12-04");
  await p.keyboard.press("Escape");
  const ambiguous=p.locator("#proposals .entry").filter({hasText:"실습 과제 other"}).first();
  await ambiguous.getByRole("button",{name:"검토",exact:true}).click();
  assert.equal(await modal.getByRole("link",{name:/원문 근거/}).count(),0);
  assert.match(await modal.innerText(),/정확한 원문 위치 확인 필요/);console.log("Lens 초안·2쪽 블록3·불명확 근거 확인");
}
module.exports={f,base,root,chromium,assert,search,lens,cookie};
