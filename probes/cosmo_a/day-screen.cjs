const {openTrial,waitForVisibleFrame} = require('./browser.cjs');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const pages={
  intake:['/','#collection','#collection .dropzone,#url-panel,#note,#history,#previous'],
  home:['/static/home.html','#overview','.home .tools a,.home #overview section'],
  map:['/static/space.html','#counts','#counts,#canvas,#camera-tools,#selection'],
  calendar:['/static/calendar.html','#month','#month,#manual,.card'],
  lens:['/static/brief.html','#proposals','#proposals,.chat, #local-tools'],
  retention:['/static/retention.html','h1','.card,details'],
  settings:['/static/settings.html','h1','.card,details']
};
async function capture(folder,day,screen,phase){
  const {browser,page,origin,fixtures,external}=await openTrial(folder);
  const dest=path.join(__dirname,'evidence','days',day);
  fs.mkdirSync(dest,{recursive:true});
  try{
    const [route,ready,selectors]=pages[screen],rows=[];
    await page.goto(origin);
    const session=await page.request.get(origin+'/api/v1/session');
    if(session.status()===401){
      await page.locator('#owner-password').fill(JSON.parse(fs.readFileSync(path.join(folder,'trial.json'))).password);
      await page.locator('#unlock button[type=submit]').click();await page.waitForURL(origin+'/static/home.html');
      await page.context().storageState({path:path.join(folder,'session.json')});
    }
    for(const width of [1440,390]){
      await page.setViewportSize({width,height:width===390?844:980});
      const target=screen==="map" && phase==="after"?route+"?"+new URLSearchParams({document:fixtures.document,version:fixtures.version,generation:1}):route;
      await page.goto(origin+target);if(screen==="map" && phase==="after")await page.locator("#selection-open:visible").waitFor();await page.locator(ready).first().waitFor();await waitForVisibleFrame(page);
      if(screen==='home' && phase==='after'){
        const add=page.locator('.home .tools [href="/"]'),action=await add.boundingBox();
        assert.ok(action.y>=0 && action.y+action.height<=page.viewportSize().height);
        const summary=(await (await page.request.get(origin+'/api/v1/home/overview')).json()).cards.collection;
        const labels=await page.locator('#week-days li').evaluateAll(items=>items.map(e=>e.getAttribute('aria-label')));
        assert.deepEqual(labels,summary.by_day.map((n,i)=>"월화수목금토일"[i]+'요일 '+n+'건'));
        assert.equal(summary.by_day.reduce((a,b)=>a+b,0),summary.added);
      }
      await page.screenshot({path:path.join(dest,screen+'-'+phase+'-'+width+'.png')});
      rows.push(await page.evaluate(selectors=>({viewport:innerWidth,overflow:document.documentElement.scrollWidth-innerWidth,
        boxes:[...document.querySelectorAll(selectors)].filter(e=>e.checkVisibility()).map(e=>{const r=e.getBoundingClientRect();
          return {text:(e.getAttribute('aria-labelledby')||e.innerText||e.id).slice(0,45),x:r.x,y:r.y,w:r.width,h:r.height}})}),selectors));
    }
    assert.deepEqual(external,[]);fs.writeFileSync(path.join(dest,screen+'-'+phase+'.json'),JSON.stringify(rows,null,2)+'\n');
    if(phase==='after')assert.ok(rows.every(r=>r.overflow===0));
  }finally{await browser.close()}
}
capture(...process.argv.slice(2)).catch(e=>{console.error(e);process.exitCode=1});
