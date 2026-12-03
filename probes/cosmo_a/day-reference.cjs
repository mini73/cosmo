const fs=require('node:fs');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {chromium}=require('playwright');
const keys=['lock','home','intake','search','evidence','map','lens','calendar','retention','settings'];
async function run(){
  const output=path.join(__dirname,'evidence','days','reference');
  fs.mkdirSync(output,{recursive:true});
  const downloads=path.join(require('node:os').homedir(),'Downloads');
  const filename=fs.readdirSync(downloads).find(n=>n.normalize('NFC')==='Cosmo 최종 디자인 후보 — V5 × 모션 통합.html');
  const browser=await chromium.launch({channel:'chrome'});
  try{
    const ctx=await browser.newContext({viewport:{width:1550,height:1100},offline:true,serviceWorkers:'block'});
    const page=await ctx.newPage();await page.goto(pathToFileURL(path.join(downloads,filename)).href);
    const boards=page.locator('.board iframe');await boards.first().waitFor({state:'attached'});
    for(const [i,key] of keys.entries()){
      const b=page.locator('.board iframe[title^="'+String.fromCodePoint(0x2460+i)+'"]');
      await b.scrollIntoViewIfNeeded();const f=await (await b.elementHandle()).contentFrame();
      await f.locator(key==='lock'?'#pw':'main').waitFor();await f.evaluate(async()=>{await document.fonts.ready;await Promise.allSettled(document.getAnimations().filter(a=>Number.isFinite(a.effect?.getComputedTiming().endTime)).map(a=>a.finished));});
      const data=await f.evaluate(()=>{
        const box=e=>{const r=e.getBoundingClientRect();return {x:Math.round(r.x),y:Math.round(r.y),w:Math.round(r.width),h:Math.round(r.height)};};
        const scope=document.querySelector('main')||document.body;
        const selectors='h1,h2,section,article,button,label,input,summary,a';
        return {text:scope.innerText,controls:[...scope.querySelectorAll(selectors)].filter(e=>e.checkVisibility()).slice(0,140).map(e=>({tag:e.tagName,name:(e.getAttribute('aria-label')||e.innerText||'').slice(0,80),class:e.className,...box(e)}))};
      });
      fs.writeFileSync(path.join(output,key+'.json'),JSON.stringify(data,null,2)+'\n');
      await b.screenshot({path:path.join(output,key+'.png')});
    }
    console.log('10 original boards captured offline');
  }finally{await browser.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1});
