const fs=require("node:fs"), path=require("node:path"), os=require("node:os");
const assert=require("node:assert/strict");
const {chromium}=require("playwright");
const {PNG}=require("pngjs");
const [input,out]=process.argv.slice(2),{base,password,seed}=JSON.parse(fs.readFileSync(input));
assert(new URL(base).hostname==="127.0.0.1" && new URL(base).port!=="8765");
const pages={
  index:["/","#collection"],home:["/static/home.html","#overview"],search:["/static/search.html","#find"],
  evidence:["/static/evidence.html?version="+seed.file+"&generation=7","#block-3"],
  space:["/static/space.html","#docs li"],brief:["/static/brief.html","#proposals .entry"],
  calendar:["/static/calendar.html?day=2026-12-04","#grid button"],retention:["/static/retention.html","#active li"],
  settings:["/static/settings.html","#owner-state"],demo:["/static/demo.html","#sample"],
  callback:["/static/subscription-callback.html?error=a&error=b","#retry"]
};
const deviceFlags=["--disable-background-networking","--window-size=1440,960"];
const matrix=[],external=[],badAssets=[],errors=[];
const write=()=>fs.writeFileSync(path.join(out,"screens.json"),JSON.stringify({matrix,external,badAssets,errors},null,1)+"\n");

// Measure ordinary text with solid ancestor backgrounds. Skip visually-hidden
// text and complex painted backgrounds that cannot be assessed from CSS colors.
function layout(){
  const rgb=s=>(s.match(/[\d.]+/g)||[]).map(Number);
  const lum=c=>c.slice(0,3).map(n=>(n/=255)<=.04045?n/12.92:((n+.055)/1.055)**2.4).reduce((v,n,i)=>v+n*[.2126,.7152,.0722][i],0);
  const failures=[],stack=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);
  let tested=0,complex=0,disabled=0,node;
  const backgrounds=new Set();
  while(node=stack.nextNode()){
    if(!node.textContent.trim())continue;
    let e=node.parentElement;
    if(!e||e.closest("script,style,option,.vh,.cand-l,[hidden]")||!e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}))continue;
    const range=document.createRange();range.selectNodeContents(node);
    if(!range.getBoundingClientRect().width)continue;
    const s=getComputedStyle(e),fg=rgb(s.color);let bg;
    for(let a=e;a;a=a.parentElement){
      const cs=getComputedStyle(a);
      if(cs.backgroundImage!=="none" || cs.opacity!=="1")break;
      const color=rgb(cs.backgroundColor);
      if(color.length===3 || color[3]===1){bg=color;break;}
      if(color[3]>0)break;
    }
    if(!bg || fg.length!==3){
      if(e.closest(":disabled, [aria-disabled=true]"))disabled++;
      else{complex++;backgrounds.add(e.id||e.className||e.tagName);e.dataset.auditContrast="true";}
      continue;
    }
    const l=[lum(fg),lum(bg)].sort((a,b)=>a-b);
    const ratio=(l[1]+.05)/(l[0]+.05),size=parseFloat(s.fontSize);
    const min=size>=24 || (size>=18.66 && Number(s.fontWeight)>=700)?3:4.5;
    tested++;if(ratio+.005<min)failures.push({element:e.id||e.className||e.tagName,ratio:+ratio.toFixed(2)});
  }
  return {width:innerWidth,overflow:Math.max(0,document.documentElement.scrollWidth-innerWidth),
    dpr:devicePixelRatio,tested,disabled,complex,backgrounds:[...backgrounds],contrast:failures,icon:!!document.querySelector("svg.emblem"),
    font:document.fonts.check('600 20px "Space Grotesk"',"Cosmo")};
}

// Compare the same pixels with and without the text to isolate glyphs on
// gradients, translucent panels and patterned backgrounds.
async function paintedContrast(page,cdp){
  const results=[];
  for(const element of await page.locator("[data-audit-contrast]").all()){
    const style=await element.evaluate(e=>{
      const css=getComputedStyle(e);
      return {color:css.color,size:parseFloat(css.fontSize),weight:Number(css.fontWeight),name:e.id||e.className||e.tagName};
    });
    const fg=style.color.match(/[\d.]+/g).map(Number);
    const luminance=rgb=>rgb.slice(0,3).map(v=>(v/=255)<=.04045?v/12.92:((v+.055)/1.055)**2.4)
      .reduce((sum,value,i)=>sum+value*[.2126,.7152,.0722][i],0);
    const nodeName=await element.evaluate(e=>{
      const unique="p"+Math.random().toString(36).slice(2);e.dataset.auditSample=unique;return unique;
    });
    const root=(await cdp.send("DOM.getDocument")).root.nodeId;
    const {nodeId}=await cdp.send("DOM.querySelector",{nodeId:root,selector:'[data-audit-sample="'+nodeName+'"]'});
    const info=await cdp.send("CSS.getBackgroundColors",{nodeId});
    const min=style.size>=24 || (style.size>=18.66 && style.weight>=700)?3:4.5;
    const contrast=rgb=>{
      const [lo,hi]=[luminance(fg),luminance(rgb)].sort((a,b)=>a-b);
      return (hi+.05)/(lo+.05);
    };
    const ratios=(info.backgroundColors||[]).filter(v=>/^rgb\(/.test(v)).map(v=>contrast(v.match(/[\d.]+/g).map(Number)));
    if(ratios.length && ratios.length===info.backgroundColors.length && Math.min(...ratios)>=min){
      results.push({element:style.name,method:"computed paint",ratio:+Math.min(...ratios).toFixed(2),min});continue;
    }
    await element.evaluate(e=>e.scrollIntoView({block:"center",inline:"center",behavior:"instant"}));
    const capture=async()=>{
      await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
      const shot=await cdp.send("Page.captureScreenshot",{format:"png",captureBeyondViewport:false});
      return PNG.sync.read(Buffer.from(shot.data,"base64"));
    };
    const old=await element.evaluate(e=>e.style.webkitTextFillColor);
    const paint=color=>element.evaluate((e,c)=>{e.style.webkitTextFillColor=c;},color);
    let pink,green,background;
    try{
      await paint("#ff00ff");pink=await capture();
      await paint("#00ff00");green=await capture();
      await paint("transparent");background=await capture();
    }finally{await paint(old);}
    let worst=Infinity,glyphPixels=0;
    // Two opposite ink colors identify glyph interiors without assuming where
    // Chrome placed the element under native zoom. Ignore unrelated repaints.
    assert.equal(pink.data.length,green.data.length);
    assert.equal(pink.data.length,background.data.length);
    for(let i=0;i<pink.data.length;i+=4){
      if(pink.data[i]-green.data[i]<128 || green.data[i+1]-pink.data[i+1]<128 ||
         pink.data[i+2]-green.data[i+2]<128)continue;
      const bg=Array.from(background.data.subarray(i,i+3));
      worst=Math.min(worst,contrast(bg));glyphPixels++;
    }
    results.push({element:style.name,method:"glyph pixels",ratio:Number.isFinite(worst)?+worst.toFixed(2):null,glyphPixels,min});
  }
  return results;
}

(async()=>{
 const profile=fs.mkdtempSync(path.join(os.tmpdir(),"cosmo-zoom-"));
 const ctx=await chromium.launchPersistentContext(profile,{channel:"chrome",headless:true,viewport:null,args:deviceFlags,reducedMotion:"reduce"});
 try{
  const p=await ctx.newPage();p.setDefaultTimeout(6500);
  await p.route("**/*",r=>{
    if(new URL(r.request().url()).origin===base)return r.continue();
    external.push(new URL(r.request().url()).origin);return r.abort();
  });
  p.on("pageerror",e=>errors.push(e.message));
  p.on("response",r=>{if(r.url().includes("/static/")&&r.status()>=400)badAssets.push(new URL(r.url()).pathname);});
  const cdp=await ctx.newCDPSession(p);
  await cdp.send("Network.enable");await cdp.send("Network.setCacheDisabled",{cacheDisabled:true});
  await cdp.send("DOM.enable");await cdp.send("CSS.enable");
  const windowId=(await cdp.send("Browser.getWindowForTarget")).windowId;
  async function view(width){
    await cdp.send("Emulation.setDeviceMetricsOverride",{width,height:960,deviceScaleFactor:1,mobile:false});
    await p.waitForFunction(n=>Math.abs(innerWidth-n)<30,width);
  }
  async function inspect(name,mode){
    await p.evaluate(()=>document.fonts.ready);
    const wm=p.locator(".wm:visible").first();
    await wm.waitFor();
    const selector=await wm.evaluate(n=>{n.dataset.auditWm="active";return '[data-audit-wm="active"]';});
    const root=(await cdp.send("DOM.getDocument")).root.nodeId;
    const {nodeId}=await cdp.send("DOM.querySelector",{nodeId:root,selector});
    const fonts=(await cdp.send("CSS.getPlatformFontsForNode",{nodeId})).fonts;
    const record={name,mode,...await p.evaluate(layout),localFont:fonts.some(f=>f.isCustomFont&&f.familyName.includes("Space Grotesk"))};
    await p.screenshot({path:path.join(out,name+"-"+mode+".png")});
    record.smallTargets=await p.evaluate(()=>[...document.querySelectorAll("button,input,select,textarea,summary,a[href]")]
      .filter(e=>e.checkVisibility() && !e.disabled && !e.closest("[inert]"))
      .flatMap(e=>{
        const rects=[e,...(e.labels||[])].map(n=>n.getBoundingClientRect());
        if(rects.some(r=>r.height>=43.9 && r.width>=43.9))return [];
        const rect=rects[0];if(!rect.width || !rect.height)return [];
        return [{tag:e.tagName,id:e.id,name:(e.getAttribute("aria-label")||e.innerText||e.title||e.type).slice(0,50),
          w:Math.round(rect.width),h:Math.round(rect.height)}];
      }));
    record.painted=await paintedContrast(p,cdp);
    const focus=[];
    const seen=new Set();
    for(let i=0;i<180;i++){
      await p.keyboard.press("Tab");
      const key=await p.evaluate(()=>{
        const e=document.activeElement;
        if(!e||e===document.body)return "";
        const all=[...document.querySelectorAll("a,button,input,select,textarea,summary,[tabindex]")];
        return [all.indexOf(e),e.tagName,e.id,e.closest("main")?"main":"nav"].join(":");
      });
      if(!key)continue;
      if(seen.has(key))break;
      seen.add(key);focus.push(key);
    }
    record.tabStops=focus.length;record.mainReached=focus.some(x=>x.endsWith(":main"));
    record.order=focus;
    const address=p.url();await p.keyboard.press("Escape");
    record.escapeStayed=p.url()===address;assert(record.escapeStayed);
    matrix.push(record);write();
  }
  await p.goto(base);await view(1440);
  const wide=await p.evaluate(()=>({w:innerWidth,d:devicePixelRatio}));
  await p.locator("#owner-password").fill("incorrect synthetic");await p.locator("#unlock button[type=submit]").click();
  await p.getByRole("status").filter({hasText:"인증 실패"}).waitFor();await inspect("locked","1440");
  async function login(){await p.locator("#owner-password").fill(password);await p.locator("#unlock button[type=submit]").click();await p.waitForURL(base+"/static/home.html");}
  await login();
  for(const mode of ["1440","390","200%"]){
    if(mode==="390")await view(390);
    if(mode==="200%"){
      await cdp.send("Emulation.clearDeviceMetricsOverride");
      await cdp.send("Browser.setWindowBounds",{windowId,bounds:{width:1440,height:960}});
      const settings=await ctx.newPage();await settings.goto("chrome://settings/appearance");
      await settings.evaluate(()=>new Promise(resolve=>chrome.settingsPrivate.setDefaultZoom(2,resolve)));
      await settings.close();await p.bringToFront();
      await p.waitForFunction((v)=>devicePixelRatio/v.d>1.95 && innerWidth<v.w*.52,wide);
    }
    for(const [name,[url,ready]] of Object.entries(pages)){
      await p.goto(base+url);await p.locator(ready).first().waitFor();
      await inspect(name,mode);
    }
    if(mode!=="1440"){
      await p.goto(base+"/static/home.html");await p.locator("#overview:visible").waitFor();
      await p.locator("#lock").evaluate(b=>b.click());await p.waitForURL(base+"/");
      await p.locator("#unlock:visible").waitFor();await inspect("locked",mode);await login();
    }
  }
  await p.goto(base+"/static/search.html");
  await p.locator("#q").focus();await p.keyboard.insertText("실습 cosmoprobefile");await p.keyboard.press("Enter");
  await p.locator("#exact li button").first().waitFor();assert.equal(await p.locator("#q").inputValue(),"실습 cosmoprobefile");
  await p.goto(base+"/static/brief.html");
  const trigger=p.getByRole("button",{name:"검토",exact:true}).first();await trigger.waitFor();
  const snapshot=await p.locator("#proposals .entry").first().ariaSnapshot();
  assert.equal(snapshot.split("Lens 관측").length-1,1);
  await trigger.focus();await p.keyboard.press("Enter");await p.locator("dialog[open]").waitFor();
  await p.keyboard.press("Escape");await p.waitForFunction(()=>!document.querySelector("dialog").open && document.activeElement.textContent==="검토");
  await p.goto(base+"/static/calendar.html?day=2026-12-04");
  await p.locator("#grid button").first().waitFor();await p.locator("#candidates").focus();await p.keyboard.press("Space");
  await p.getByRole("button",{name:/2026-12-04 확정 1 제안 [1-9]/}).waitFor();
  await p.goto(base+"/static/retention.html");
  const impact=p.getByRole("button",{name:"삭제 영향 확인"}).first();await impact.focus();await p.keyboard.press("Enter");
  await p.locator("#review[open]").waitFor();await p.keyboard.press("Escape");
  await p.waitForFunction(()=>document.activeElement.textContent==="삭제 영향 확인");
  await p.goto(base+"/static/demo.html");await p.locator("#reset").focus();await p.keyboard.press("Enter");
  await p.locator("#confirm[open]").waitFor();await p.keyboard.press("Escape");
  assert(await p.locator("#reset").evaluate(b=>b===document.activeElement));
  await p.goto(base+"/static/space.html");await p.locator("#canvas[data-nodes]").waitFor();
  const reduced=await p.evaluate(async()=>{
    if(!document.querySelector("#reduce").checked)return false;
    const group=document.querySelector("#groups button");
    group.click();
    await new Promise(resolve=>requestAnimationFrame(resolve));
    return document.querySelector("#cancel").disabled && document.querySelector("#crumbs").children.length===2;
  });
  assert(reduced,"Reduced motion must finish in the next frame");
  await p.locator("#home").click();
  const row=p.locator('[data-open="'+seed.doc+'"]').locator("..");
  const select=row.getByRole("button",{name:/공간에서 선택/});
  await select.press("Enter");await p.locator("#selection-open:visible").waitFor();
  const glLost=await p.evaluate(()=>{
    const canvas=document.querySelector("#canvas");
    const gl=canvas.getContext("webgl2")||canvas.getContext("webgl");
    const ext=gl.getExtension("WEBGL_lose_context");if(!ext)return false;
    ext.loseContext();return true;
  });
  assert(glLost);await p.locator("#fallback #docs [aria-current]").waitFor();
  assert.equal(await p.locator("#fallback [aria-current] [data-open]").getAttribute("data-open"),seed.doc);
  assert.match(await p.locator("#reason").innerText(),/WebGL/);
  await select.press("Enter");await p.locator("#selection-open:visible").waitFor();
  assert(await select.evaluate(b=>b===document.activeElement),"Keyboard selection lost its focus after refresh");
  // Explicit WebGL loss in a fresh load exercises fallback without switching host GPU settings.
  await p.addInitScript(()=>{const get=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(type,...args){return type.includes("webgl")?null:get.call(this,type,...args);};});
  await p.goto(base+"/static/space.html");await p.locator("#fallback #docs li").first().waitFor();
  assert.match(await p.locator("#reason").innerText(),/WebGL|라이브러리/);
  assert(await p.locator("#reduce").isChecked());
  const group=p.locator("#groups button").filter({hasText:"시험분류"}).first();
  await group.focus();await p.keyboard.press("Enter");await p.waitForFunction(()=>document.querySelector("#crumbs").textContent.includes("시험분류"));
  const open=p.locator('[data-open="'+seed.doc+'"]');
  await open.locator("..").getByRole("button",{name:/공간에서 선택/}).press("Enter");
  await p.locator("#selection-open:visible").waitFor();await open.focus();await p.keyboard.press("Enter");
  await p.locator("#block-3").waitFor();await p.locator("#back-search").press("Enter");
  await p.waitForFunction(id=>document.activeElement.dataset.open===id && document.querySelector("#docs [aria-current] [data-open]")?.dataset.open===id,seed.doc);
  await p.locator("#selection-open").press("Enter");await p.locator("#block-3").waitFor();
  await p.locator("#back-search").press("Enter");await p.waitForFunction(()=>document.activeElement.id==="selection-open");
  assert.equal(matrix.length,36);
  const issues=matrix.filter(r=>r.smallTargets.length||r.overflow>1||r.contrast.length||r.painted.some(v=>v.ratio===null || v.ratio<v.min)||!r.localFont||!r.icon||!r.tabStops||!r.mainReached);
  assert.deepEqual(issues,[]);assert.deepEqual(external,[]);assert.deepEqual(badAssets,[]);assert.deepEqual(errors,[]);
  console.log("PASS 11 pages + lock, offline assets, 3 sizes including actual 200% zoom, tab order, Korean/English query, dialogs, accessible names and fallback evidence focus");
 }finally{write();await ctx.close();fs.rmSync(profile,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
