const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const {dayEvidence,openTrial}=require('./browser.cjs');
(async()=>{
 const {browser,page,origin,external}=await openTrial(process.argv[2]);
 try{
  const dir=dayEvidence('d18'),originals=[];
  await page.goto(origin);await page.locator('#collection').waitFor();
  const attempt=Date.now();
  for(const k of ['retain','remove']){
    const title='D18-'+attempt+'-'+k+'.txt',data='D18 synthetic '+k+' '+attempt;
    await page.locator('#files').setInputFiles({name:title,mimeType:'text/plain',buffer:Buffer.from(data)});
    const a=page.locator('#collected').getByRole('link',{name:title+' · 원본 열기'});await a.waitFor();
    const href=await a.getAttribute('href');const bytes=await (await page.request.get(origin+href)).body();assert.equal(bytes.toString(),data);
    originals.push({title,id:href.split('/').pop(),sha256:crypto.createHash('sha256').update(bytes).digest('hex')});
  }
  await page.goto(origin+'/static/retention.html');const promise=page.waitForResponse(r=>r.url().endsWith('/api/v1/backups'));
  await page.locator('#backup').click();const res=await promise;assert.equal(res.status(),201);const point=(await res.json()).name;
  const down=page.waitForEvent('download');await page.getByRole('link',{name:/내보내기/}).click();
  await (await down).saveAs(path.join(process.argv[2],'d18-export.zip'));
  assert.deepEqual(external,[]);fs.writeFileSync(path.join(dir,'backup.json'),JSON.stringify({point,originals,status:201,external},null,2)+'\n');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
