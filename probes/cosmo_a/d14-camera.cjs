const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {dayEvidence,openTrial}=require('./browser.cjs');
(async()=>{
  const {browser,page,origin,fixtures,external}=await openTrial(process.argv[2]);
  const ai=[];
  page.on('request',r=>{if(r.method()==='POST' && /assistant\/ask|\/analyze|\/chat/.test(r.url()))ai.push(new URL(r.url()).pathname)});
  try{
    await page.goto(origin+'/static/space.html?'+new URLSearchParams({document:fixtures.document,version:fixtures.version,generation:1}));
    const open=page.locator('#selection-open');await open.waitFor();
    // Keep the map visible after the product saves the camera for return from the original.
    await open.evaluate(a=>a.addEventListener('click',e=>e.preventDefault()));
    async function camera(){await open.click();return page.evaluate(()=>history.state.map.camera)}
    async function drag(modifier){
      const canvas=page.locator('#canvas');await canvas.scrollIntoViewIfNeeded();const box=await canvas.boundingBox();
      const x=box.x+box.width*.22,y=box.y+box.height*.35;
      await page.mouse.move(x,y);if(modifier)await page.keyboard.down(modifier);
      await page.mouse.down();await page.mouse.move(x+55,y+17,{steps:6});await page.mouse.up();
      if(modifier)await page.keyboard.up(modifier);
    }
    const before=await camera();await drag();const orbit=await camera();
    assert.notEqual(orbit.yaw,before.yaw);assert.notEqual(orbit.pitch,before.pitch);
    await drag('Shift');const pan=await camera();assert.notEqual(pan.x,orbit.x);assert.notEqual(pan.y,orbit.y);
    await page.locator('#near').click();const zoom=await camera();assert.ok(zoom.radius<pan.radius);
    await page.locator('#far').click();const out=await camera();assert.ok(out.radius>zoom.radius);
    const group=page.locator('#groups button').first();await group.click();
    await page.waitForFunction(()=>document.querySelector('#crumbs').children.length>1);
    await page.locator('#back').click();await page.waitForFunction(()=>document.querySelector('#crumbs').children.length===1);
    assert.deepEqual(ai,[]);assert.deepEqual(external,[]);
    fs.writeFileSync(path.join(dayEvidence('d14'),'camera.json'),JSON.stringify({before,orbit,pan,zoom,out,groupBack:true,ai,external},null,2)+'\n');
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
