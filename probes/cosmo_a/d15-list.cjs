const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {openTrial}=require('./browser.cjs');
const dir=path.join(__dirname,'evidence/days/d15');
async function check(folder){
  fs.mkdirSync(dir,{recursive:true});
  const records=[];
  for(const mode of ['manual','context-lost','no-webgl']){
    const {browser,context,page,origin,fixtures,external}=await openTrial(folder);
    try{
      if(mode==='no-webgl')await context.addInitScript(()=>{
        const get=HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext=function(type,...args){return type.includes('webgl')?null:get.call(this,type,...args)};
      });
      const route='/static/space.html?'+new URLSearchParams({document:fixtures.document,version:fixtures.version,generation:1});
      await page.goto(origin+route);await page.locator('#selection-open:visible').waitFor();
      const display=page.locator('#display'),reason=page.locator('#reason');
      if(mode==='manual')await display.press('Enter');
      if(mode==='context-lost'){
        await page.locator('#canvas').focus();
        const lost=await page.locator('#canvas').evaluate(c=>{const ext=c.getContext('webgl2')?.getExtension('WEBGL_lose_context');if(!ext)return false;ext.loseContext();return true});
        assert.ok(lost);
      }
      await page.locator('#fallback #docs').waitFor();
      const why=await reason.innerText();
      assert.match(why,mode==='manual'?/목록 보기/:mode==='context-lost'?/중단/:/WebGL/);
      if(mode==='context-lost')assert.equal(await page.evaluate(()=>document.activeElement?.dataset.select),fixtures.document);
      if(mode==='context-lost')await display.click(); // Retry builds a fresh renderer when supported.
      if(mode==='context-lost' && await page.locator('#canvas').isVisible())await display.click();
      const q=page.locator('#q');await q.fill('Cosmo-A-current');await q.press('Enter');
      const open=page.locator('#docs [data-open="'+fixtures.document+'"]');
      await open.waitFor();await open.press('Enter');await page.locator('#blocks li').first().waitFor();
      const evidence=new URL(page.url());assert.equal(evidence.searchParams.get('version'),fixtures.version);
      await page.locator('#back-search').press('Enter');
      await page.waitForFunction(id=>document.activeElement?.dataset.open===id,fixtures.document);
      assert.equal(await q.inputValue(),'Cosmo-A-current');
      const selected=await page.locator('#docs [aria-current=true] [data-open]').getAttribute('data-open');
      assert.equal(selected,fixtures.document);
      await page.screenshot({path:path.join(dir,mode+'.png')});
      records.push({mode,why,selected,restoredQuery:await q.inputValue(),returnedFocus:'original list button',external});
      assert.deepEqual(external,[]);
    }finally{await browser.close()}
  }
  fs.writeFileSync(path.join(dir,'list.json'),JSON.stringify(records,null,2)+'\n');
}
check(process.argv[2]).catch(e=>{console.error(e);process.exitCode=1});
