const assert=require("node:assert/strict");
const {randomUUID}=require("node:crypto");
const {openTrial}=require("./browser.cjs");

async function run(){
 const {page,context,browser,origin,fixtures,external}=await openTrial(process.argv[2],{reducedMotion:"reduce"});
 try{
  const api="/api/v1/planner";
  const get=async path=>(await context.request.get(origin+path)).json();
  const {csrf}=await get("/api/v1/status");
  async function write(path,body){
   const result=await context.request.post(origin+api+path,{headers:{"X-CSRF-Token":csrf,Origin:origin},data:body});
   assert.ok(result.ok(),await result.text());
   return result.json();
  }
  const data=await get(api), proposal=data.proposals.find(p=>p.version===fixtures.dated);
  const date=new Date(Date.parse(data.today)+2*86400000).toISOString().slice(0,10);
  const fields={...proposal.draft,title:"발표용 과제 제출 점검",domain:"과제",kind:"deadline",date,checks:["소스 파일","검증표"].map(text=>({text,done:false}))};
  const approved=await write("/proposals/"+proposal.id+"/approve",{key:randomUUID(),revision:proposal.revision,fields});
  const manual=await write("/items",{key:randomUUID(),fields:{...fields,title:"날짜 없는 과제",kind:"task",date:null,checks:[]}});
  await page.goto(origin+"/static/brief.html");
  const jump=page.locator("#assignment-shortcut"), card=page.locator('[data-item="'+approved.item+'"]');
  await jump.getByText(/준비 0\/2/).waitFor();
  await jump.click();
  const first=card.getByRole("checkbox",{name:"소스 파일"});
  await first.focus();await first.press("Space");
  await card.getByText(/준비 1\/2/).waitFor();
  await page.reload();await card.getByText(/준비 1\/2/).waitFor();assert.ok(await first.isChecked());
  await card.getByRole("link").first().click();await page.waitForURL(/evidence.*#block-/);
  await page.getByRole("link",{name:"비서로 돌아가기"}).click();await card.waitFor();
  await page.locator('#domain-tabs [data-domain="전체"]').click();await jump.getByText(/준비 1\/2/).waitFor();
  await jump.click();
  const empty=page.locator('[data-item="'+manual.item+'"]');
  await empty.getByRole("button",{name:"제출물 추가"}).click();await page.getByRole("dialog").waitFor();
  await page.keyboard.press("Escape");
  const stale=await context.newPage();await stale.goto(origin+"/static/brief.html");
  await stale.locator("#assignment-shortcut").click();
  const staleCard=stale.locator('[data-item="'+approved.item+'"]');
  await card.getByRole("checkbox",{name:"검증표"}).click();await card.getByText(/준비 2\/2/).waitFor();
  await staleCard.getByRole("checkbox",{name:"검증표"}).click();
  await stale.locator("#status").getByText(/저장되지 않았습니다/).waitFor();
  assert.equal((await get(api)).items.find(i=>i.id===approved.item).fields.done,false);
  await page.route("**/items/*/edit",r=>r.fulfill({status:503,contentType:"application/json",body:'{"error":"시험 저장 실패"}'}));
  await first.click();await page.locator("#status").getByText(/시험 저장 실패/).waitFor();
  assert.ok(await first.isChecked());
  await page.unroute("**/items/*/edit");
  await write("/sources/"+fixtures.dated,{allowed:false});
  await page.reload();await card.waitFor();assert.equal(await card.getByRole("link").count(),0);
  await page.setViewportSize({width:390,height:844});
  await page.locator("#domain").selectOption("전체");await jump.click();
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await page.goto(origin+"/static/calendar.html?day="+date);
  await page.locator("#items").getByText(/발표용 과제 제출 점검/).first().waitFor();
  assert.deepEqual(external,[]);
  console.log("PASS Chrome + PostgreSQL: approval, keyboard, reload, overview, original round-trip, empty checklist, stale revision, failed save, revoked source, mobile, calendar; zero external browser requests.");
 }finally{await browser.close();}
}
run().catch(error=>{console.error(error);process.exitCode=1;});
