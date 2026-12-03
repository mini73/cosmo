const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const {openTrial}=require('./browser.cjs');
(async()=>{
 const {browser,page,origin,external}=await openTrial(process.argv[2]);
 const dir=path.join(__dirname,'evidence/days/d17'),marker='retention'+Date.now(),ids=[];
 const file=i=>marker+i+'.txt',root='/api/v1/retention',hash=b=>crypto.createHash('sha256').update(b).digest('hex');
 const get=async route=>(await page.request.get(origin+route)).json();
 async function search(id){return (await get('/api/v1/search?q='+marker)).results.some(r=>r.source===id || r.original_version===id)}
 async function upload(i){await page.locator('#files').setInputFiles({name:file(i),mimeType:'text/plain',buffer:Buffer.from(marker+' '+i)});
 const link=page.locator('#collected').getByRole('link',{name:file(i)+' · 원본 열기'});await link.waitFor();return (await link.getAttribute('href')).split('/').pop()}
 try{
   await page.goto(origin);await page.locator('#collection').waitFor();for(const i of ['A','B'])ids.push(await upload(i));
   await page.goto(origin+'/static/retention.html');
   const row=(list,i)=>page.locator('#'+list+' li').filter({has:page.getByText(file(i),{exact:true})});
   await row('active','A').waitFor();const initial=parseInt(await page.locator('#active-count').innerText());
   const deadline=Date.now()+15000;while(!(await search(ids[0])) && Date.now()<deadline)await new Promise(r=>setTimeout(r,250));
   assert.ok(await search(ids[0]));
   const posts=[];page.on('request',r=>{if(r.method()==='POST' && r.url().includes(root))posts.push(new URL(r.url()).pathname)});
   let release,sent;const hold=new Promise(r=>release=r),outgoing=new Promise(r=>sent=r);
   await page.route('**/'+ids[0]+'/trash',async r=>{sent();await hold;await r.continue()});
   await row('active','A').getByRole('button',{name:'휴지통으로'}).dblclick();await outgoing;
   assert.equal(parseInt(await page.locator('#active-count').innerText()),initial);
   release();await row('trash','A').waitFor();await page.unroute('**/'+ids[0]+'/trash');
   assert.equal(posts.length,1);assert.ok(await row('active','B').isVisible());assert.equal(await search(ids[0]),false);
   assert.equal((await get('/api/v1/map')).documents.some(d=>d.version===ids[0]),false);
   assert.equal(parseInt(await page.locator('#active-count').innerText()),initial-1);
   const undo=page.locator('#undo-trash');await undo.waitFor();await undo.press('Enter');await row('active','A').waitFor();
   await page.waitForFunction(id=>document.activeElement?.closest('li')?.dataset.target===id,ids[0]);
   const firstHash=hash(await (await page.request.get(origin+'/api/v1/originals/'+ids[0])).body());assert.equal(firstHash,hash(Buffer.from(marker+' A')));
   let actualStatus;
   await page.route('**/'+ids[0]+'/trash',async r=>{const response=await r.fetch();actualStatus=response.status();await r.abort('failed')});
   await row('active','A').getByRole('button',{name:'휴지통으로'}).click();await row('trash','A').waitFor();
   assert.equal(actualStatus,200);await page.unroute('**/'+ids[0]+'/trash');
   await row('trash','A').getByRole('button',{name:'복원'}).dblclick();await row('active','A').waitFor();
   assert.equal(posts.filter(p=>p.endsWith(ids[1]+'/trash')).length,0);assert.ok(await search(ids[0]));
   await page.route('**/api/v1/retention',r=>r.fulfill({status:503,json:{error:'휴지통을 불러오지 못했습니다.'}}));
   await page.reload();await page.getByText('휴지통을 불러오지 못했습니다.',{exact:true}).waitFor();
   assert.equal(await page.getByText('휴지통이 비어 있습니다.',{exact:true}).count(),0);
   assert.equal(await page.locator('#trash-count').innerText(),'—');await page.unroute('**/api/v1/retention');
   await page.locator('#refresh').click();await row('active','A').waitFor();
   assert.deepEqual(external,[]);await page.screenshot({path:path.join(dir,'restored.png')});
   fs.writeFileSync(path.join(dir,'retention.json'),JSON.stringify({ids,initial,originalHash:firstHash,posts,afterLostResponse:actualStatus,external},null,2)+'\n');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
