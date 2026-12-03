const {assert,f,base,chromium,root,search,lens,cookie}=require("./browser.cjs");
async function map(p){
  const address=(version=f.file)=>base+"/static/space.html?"+new URLSearchParams({document:f.doc,version,generation:7});
  await p.goto(address());
  await p.waitForFunction(()=>document.querySelector("#detail-summary").textContent.includes("저장된 합성 요약"));
  const gl=await p.locator("#canvas").evaluate(n=>{
    const g=n.getContext("webgl2")||n.getContext("webgl"),ext=g.getExtension("WEBGL_debug_renderer_info");
    return g.getParameter(ext?ext.UNMASKED_RENDERER_WEBGL:g.RENDERER);
  });
  assert.equal(await p.locator("#canvas").getAttribute("data-selected"),f.doc);
  assert.match(await p.locator("#detail-reasons").innerText(),/시험분류/);
  assert.match(await p.locator("#groups").innerText(),/시험분류 \(1\)/);
  assert.match(await p.locator("#format-legend").innerText(),/PDF/);
  assert.match(await p.locator("#format-legend").innerText(),/URL/);
  assert(await p.evaluate(()=>window.drawn.has("PDF") && window.drawn.has("시험분류 1") && window.drawn.has("추가분류 1")));
  const documents=(await (await p.request.get(base+"/api/v1/map")).json()).documents;
  const exampleByFormat=new Map(documents.map(d=>[d.link?"URL":d.format.toUpperCase(),d]));
  const legend=await p.locator("#format-legend").innerText();
  for(const [format,doc] of exampleByFormat){
    await p.evaluate(()=>window.drawn.clear());
    await p.locator("#q").fill(doc.id);
    assert(legend.split(" · ").includes(format),format);
    assert(await p.evaluate(mark=>window.drawn.has(mark),format),format);
    assert((await p.locator("#docs li").innerText()).includes(format));
  }
  const expected=new Map();
  for(const d of documents)for(const root of new Set(d.paths.map(path=>path[0])))expected.set(root,1+(expected.get(root)||0));
  await p.locator("#q").fill("");
  const groupLabels=await p.locator("#groups button").allTextContents();
  for(const [name,count] of expected)assert(groupLabels.includes(name+" ("+count+")"));
  console.log("형식·범례·목록",exampleByFormat.size,"분류별 고유 수",expected.size);
  await p.locator("#q").fill("아무것도없음");
  await p.locator("#show-selection:visible").waitFor();
  assert.equal(await p.locator("#canvas").getAttribute("data-selected"),"");
  await p.locator("#show-selection").click();assert.equal(await p.locator("#canvas").getAttribute("data-selected"),f.doc);
  const copyParams=new URLSearchParams({document:f.link,version:f.link,generation:f.rev});
  await p.goto(base+"/static/space.html?"+copyParams);
  await p.waitForFunction(()=>document.querySelector("#detail-reasons").textContent.includes("문서 간 관계 없음"));
  assert.match(await p.locator("#detail-preview").innerText(),/cosmoprobefile/);
  assert.match(await p.locator("#format-legend").innerText(),/URL/);
  assert(await p.evaluate(()=>window.drawn.has("URL")));
  await p.goto(address(f.old));await p.locator("#selection-open:visible").waitFor();
  assert.match(await p.locator("#detail-preview").innerText(),/실습 과제 old/);
  assert((await p.locator("#selection-open").getAttribute("href")).includes(f.old));
  await p.locator('#docs [aria-current] [data-open]').click();
  await p.waitForURL("**/static/evidence.html?*");
  assert.equal(new URL(p.url()).searchParams.get("version"),f.old);
  await p.goto(address(f.removed));await p.waitForFunction(()=>document.querySelector("#detail-status").textContent.includes("찾을 수 없습니다"));
  assert.equal(await p.locator("#docs [aria-current]").count(),0);
  assert(await p.locator("#selection-open").isHidden());
  await p.locator("#q").fill("동명");
  const select=id=>p.locator('#docs li').filter({has:p.locator('[data-open="'+id+'"]')}).getByRole("button",{name:/공간에서 선택/});
  let release,started;
  const gate=new Promise(r=>release=r),seen=new Promise(r=>started=r);
  const delayed="**/map/documents/"+f.doc+"/detail?*";
  await p.route(delayed,async r=>{const res=await r.fetch();started();await gate;await r.fulfill({response:res});});
  await select(f.doc).click();await seen;await select(f.otherdoc).click();
  await p.waitForFunction(()=>document.querySelector("#detail-status").textContent.includes("일부 추출"));
  release();await p.unrouteAll({behavior:"wait"});
  assert.match(await p.locator("#detail-preview").innerText(),/실습 과제 other/);
  assert.match(await p.locator("#detail-summary").innerText(),/없음/);
  assert.equal(await p.locator("#canvas").getAttribute("data-selected"),f.otherdoc);
  await p.locator("#selection-open").click();assert.equal(new URL(p.url()).searchParams.get("version"),f.other);
  await p.locator("#back-search").click();await p.locator("#selection-open:visible").waitFor();
  await p.locator("#full").click();await p.waitForFunction(()=>document.fullscreenElement?.id==="stage");
  await p.locator("#stage #camera-tools").waitFor({state:"attached"});
  assert.equal(await p.locator("#full").getAttribute("aria-pressed"),"true");
  await p.locator("#full").click();await p.waitForFunction(()=>!document.fullscreenElement);
  const beforeWidth=await p.locator("#canvas").evaluate(n=>n.width);
  await p.setViewportSize({width:999,height:738});
  await p.waitForFunction(w=>document.querySelector("#canvas").width!==w,beforeWidth);
  const afterWidth=await p.locator("#canvas").evaluate(n=>n.width);
  await p.locator("#camera-tools summary").click();await p.locator("#front").click();await p.locator("#depth").click();
  const camera=()=>p.evaluate(()=>{document.querySelector("#selection-open").onclick();return history.state.map.camera;});
  const before=await camera();await p.locator("#free").click();
  const steps={};
  for(const [key,axis,sign] of [["w","z",-1],["s","z",1],["a","x",-1],["d","x",1],["q","y",-1],["e","y",1]]){
    const at=await camera();await p.keyboard.down(key);await p.waitForTimeout(270);await p.keyboard.up(key);
    const end=await camera(),delta=end[axis]-at[axis];assert(sign*delta>0,key+" "+delta);steps[key]=+delta.toFixed(3);
    for(const other of ["x","y","z"].filter(k=>k!==axis))assert.equal(end[other],at[other]);
  }
  async function stepAt(speed){
    await p.locator("#speed").fill(String(speed));
    const at=await camera();await p.locator("#directions").getByText("앞",{exact:true}).click();
    return +(at.z-(await camera()).z).toFixed(3);
  }
  assert.equal(await stepAt(1),1);assert.equal(await stepAt(8),8);
  async function keyAt(speed){
    await p.locator("#speed").fill(String(speed));await p.locator("#canvas").focus();
    const at=await camera(),start=performance.now();
    await p.keyboard.down("d");await p.waitForTimeout(320);await p.keyboard.up("d");
    return ((await camera()).x-at.x)*1000/(performance.now()-start);
  }
  const slow=await keyAt(1),fast=await keyAt(8);assert(slow>0 && fast>2*slow);
  console.log("키보드 속도 1/8 초당 이동",slow.toFixed(2),fast.toFixed(2));
  await p.locator("#canvas").focus();await p.keyboard.down("w");await p.waitForTimeout(200);await p.locator("#stop").click();
  const stopped=await camera();await p.waitForTimeout(150);assert.deepEqual(await camera(),stopped);await p.keyboard.up("w");
  await p.locator("#q").fill("");await p.locator("#q").pressSequentially("wasdqe");assert.deepEqual(await camera(),stopped);
  await p.keyboard.press("Escape");assert.deepEqual(await camera(),before);
  console.log("지도",gl,"canvas",beforeWidth,afterWidth,"이동",JSON.stringify(steps),"속도 1/8, 정지·입력 이동 0, Esc 복귀");
}
(async()=>{
 const b=await chromium.launch({channel:"chrome",args:["--enable-unsafe-swiftshader"]});
 try{
 for(const width of (process.argv[4]==="map"?[1440]:[1440,390])){
   const c=await b.newContext({viewport:{width,height:844},timezoneId:"Asia/Seoul"});
   await c.route("**/*",r=>new URL(r.request().url()).origin===base?r.continue():r.abort());
   await c.addCookies([{name:"gyeol_session",value:cookie,url:base}]);
   const p=await c.newPage();p.setDefaultTimeout(8000);
   const external=[],externalAnalysis=[];
   c.on("request",r=>{if(!r.url().startsWith(base+"/"))external.push(r.url());
     if(r.method()==="POST" && /analysis|answers|\/chat/.test(r.url()))externalAnalysis.push(r.url());});
   await p.addInitScript(()=>{window.drawn=new Set();const fill=CanvasRenderingContext2D.prototype.fillText;
     CanvasRenderingContext2D.prototype.fillText=function(s,...args){window.drawn.add(s);return fill.call(this,s,...args);};});
   if(process.argv[4]!=="map"){await search(p,c,width);await lens(p,c);}
   if(width===1440 && process.argv[4]!=="search")await map(p);
   assert.deepEqual(external,[]);assert.deepEqual(externalAnalysis,[]);console.log(width,"통과");await c.close();
 }
 }finally{await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
