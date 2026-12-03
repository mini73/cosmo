// Each input line requests one sample. Only measurements are written to stdout.
const {chromium}=require("playwright"), crypto=require("node:crypto"), readline=require("node:readline");
const base=process.argv[2];
if(new URL(base).hostname!=="127.0.0.1" || new URL(base).port==="8765")throw Error("trial required");
(async()=>{
  const browser=await chromium.launch({channel:"chrome"});
  try{
    let context,page;
    for await(const line of readline.createInterface({input:process.stdin})){
      const {i,mode}=JSON.parse(line);
      if(!context || mode==="cold"){
        await context?.close();
        context=await browser.newContext({viewport:{width:1440,height:900}});
        await context.route("**/*",r=>new URL(r.request().url()).origin===base?r.continue():r.abort());
        await context.addCookies([{name:"gyeol_session",value:process.env.TRIAL_SESSION,url:base}]);
        page=await context.newPage();
      }
      const n=1+197*i,code="bench"+String(n).padStart(5,"0");
      const id=crypto.createHash("md5").update("doc-"+n).digest("hex").replace(/^(........)(....)(....)(....)(............)$/,"$1-$2-$3-$4-$5");
      await page.goto(base+"/static/search.html");
      await page.locator("#q").fill(code);
      const begin=await page.evaluate(()=>performance.now());
      await page.locator('#find button[type="submit"]').click();
      await page.waitForFunction(n=>document.querySelector("#exact button")?.textContent==="부하 시험 "+n+".txt",n);
      const search=await page.evaluate(t=>(performance.now()-t)/1000,begin);
      await page.locator('nav a[href="/static/space.html"]').click();
      await page.waitForFunction(()=>document.querySelector("#counts")?.textContent.includes("전체 10000건"));
      const map=await page.evaluate(()=>performance.now()/1000);
      // Filter in advance to keep the measured action a document selection.
      await page.locator("#q").fill(id);
      const button=page.locator("#docs li").getByRole("button",{name:/공간에서 선택/}).first();
      const selected=await page.evaluate(()=>performance.now());
      await button.click();
      await page.waitForFunction(code=>document.querySelector("#detail-preview").textContent.includes(code) &&
          document.querySelector("#detail-reasons").textContent.includes("분류 소속") &&
          !document.querySelector("#detail-reasons").textContent.includes("확인 중"),code);
      const select=await page.evaluate(t=>(performance.now()-t)/1000,selected);
      console.log(JSON.stringify({search,map,select}));
    }
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
