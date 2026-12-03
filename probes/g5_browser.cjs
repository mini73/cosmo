const {chromium}=require("playwright");
const fs=require("node:fs"), path=require("node:path"), os=require("node:os");
const assert=require("node:assert/strict");
(async()=>{
  const base="http://127.0.0.1:8765";
  const context=await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(),"gyeol-g5-")),{
    channel:"chromium",headless:false,ignoreDefaultArgs:["--disable-extensions"],args:["--enable-unsafe-extension-debugging"]
  });
  try {
    const p=await context.newPage();
    await p.goto(base);
    await p.locator("#unlock input").fill(fs.readFileSync("runtime/part2-test-password","utf8"));
    await p.locator("#unlock button[type=submit]").click();
    await p.locator("#collection:not([hidden])").waitFor();
    for (const alt of [false,true]){
      if(alt) await p.route("**/static/base.css",async route=>{
        const r=await route.fetch();await route.fulfill({response:r,body:await r.text()+"\n"+fs.readFileSync("probes/alternate.css","utf8")});
      });
      await p.goto(base+"/static/search.html");
      await p.locator("#q").fill("WPA2");
      await p.locator("#find").press("Enter");
      const row=p.locator("#exact button").filter({hasText:"U001"}).first();
      await row.click();
      await p.locator("#open").click();
      await p.locator("#blocks li").first().waitFor();
      await p.goto(base+"/static/brief.html");
      await p.waitForFunction(()=>document.querySelectorAll("#source option").length>1);
      await p.locator("#domain").selectOption("공부");
      const review=p.locator("#proposals .entry button").filter({hasText:"검토"}).first();
      await review.click();await p.locator("dialog[open]").waitFor();await p.keyboard.press("Escape");
      console.log(alt?"alternate":"default","design search, original evidence and review visible");
    }
    const cdp=await context.browser().newBrowserCDPSession();
    const {id}=await cdp.send("Extensions.loadUnpacked",{path:path.resolve("extension")});
    assert.ok(id);
    console.log("Chrome loaded extension",id);
    await p.goto(base);
    await p.locator("#collection:not([hidden])").waitFor();
    const src=await context.newPage();
    const url="https://fixture.invalid/"+Date.now();
    await src.route("https://fixture.invalid/**",r=>r.fulfill({contentType:"text/html",body:"<p>selected synthetic text</p><div>unselected</div>"}));
    await src.goto(url);
    await src.locator("p").evaluate(n=>{const range=document.createRange();range.selectNodeContents(n);getSelection().removeAllRanges();getSelection().addRange(range);});
    const session=await context.newCDPSession(src);
    const {targetInfo}=await session.send("Target.getTargetInfo");
    const {targetInfos}=await cdp.send("Target.getTargets",{filter:[{}]});
    const tab=targetInfos.find(t=>t.type==="tab" && (t.targetId===targetInfo.parentId || t.url===url));
    assert.ok(tab,"source tab target");
    async function popup(locked=false){
      await src.bringToFront();
      const [view]=await Promise.all([context.waitForEvent("page",{timeout:10000}),
        cdp.send("Extensions.triggerAction",{id,targetId:tab.targetId})]);
      await view.getByText(locked?"잠김 · Cosmo에서 잠금을 풀어 주세요.":"잠금 해제됨",{exact:true}).waitFor();
      assert.equal(await view.locator("#send").isDisabled(),locked);
      assert.equal(await view.locator("#url").inputValue(),url);
      assert.equal(await view.locator("#excerpt").inputValue(),"selected synthetic text");
      return view;
    }
    const count=async()=>((await (await p.request.get(base+"/api/v1/collection")).json()).files).length;
    const initial=await count();
    let view=await popup();await view.locator("#cancel").click();
    assert.equal(await count(),initial);
    view=await popup();await view.locator("#send").click();
    await view.getByText("원본 저장됨 · 본문 추출은 Cosmo에서 확인하세요.").waitFor();
    const files=(await (await p.request.get(base+"/api/v1/collection")).json()).files;
    let matched=false;
    for(const f of files.filter(f=>f.name==="브라우저 공유.txt")){
      const body=await (await p.request.get(base+"/api/v1/originals/"+f.version)).text();
      if(body===url+"\n\nselected synthetic text")matched=true;
    }
    assert.ok(matched);
    await view.close();
    await p.locator("#lock").click();await p.locator("#collection[hidden]").waitFor({state:"attached"});
    view=await popup(true);await view.getByRole("button",{name:"Cosmo 열기"}).waitFor();
    console.log("activeTab selection, cancel and confirmed loopback original passed");
  } finally {await context.close();}
})().catch(e=>{console.error(e.message);process.exitCode=1;});
