const {dayEvidence,openTrial}=require('./browser.cjs');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const digest=data=>crypto.createHash('sha256').update(data).digest('hex');
async function run(folder){
  const {browser,page,origin,external}=await openTrial(folder);
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'cosmo-d12-')),cases=[];
  const rows=page.locator('#collected');
  async function verify(name,bytes,which=0){
    const link=rows.getByRole('link',{name:name+' · 원본 열기',exact:true}).nth(which);
    await link.waitFor();const response=await page.request.get(origin+await link.getAttribute('href'));
    assert.equal(response.status(),200);const sha256=digest(await response.body());
    assert.equal(sha256,digest(bytes));cases.push({name,sha256,which});
  }
  try{
    await page.goto(origin);await page.locator('#files').waitFor({state:'attached'});await page.locator('#collection:visible').waitFor();
    const name='D12-동명.txt',bytes=['한글 첫 원본','Different second content','한글 첫 원본'];
    let attempt=0;
    await page.route('**/api/v1/batches/*/files/*',async r=>{attempt++;if(attempt===2)return r.fulfill({status:503,json:{error:'합성 저장 실패'}});await r.continue();});
    await page.locator('#files').setInputFiles(bytes.map(body=>({name,mimeType:'text/plain',buffer:Buffer.from(body)})));
    await rows.getByRole('button',{name:'이 파일 다시 저장'}).waitFor();
    await verify(name,bytes[0]);await verify(name,bytes[2],1);
    await rows.getByRole('button',{name:'이 파일 다시 저장'}).click();
    await rows.getByRole('link',{name:name+' · 원본 열기',exact:true}).nth(2).waitFor();
    await verify(name,bytes[1],1);await verify(name,bytes[2],2);assert.equal(attempt,4);
    await page.unroute('**/api/v1/batches/*/files/*');
    fs.mkdirSync(path.join(temp,'nested'));fs.writeFileSync(path.join(temp,'nested','picked.txt'),'folder original');
    await page.locator('#folder').setInputFiles(temp);const rel=path.basename(temp)+'/nested/';
    await verify(rel+'picked.txt','folder original');
    fs.writeFileSync(path.join(temp,'nested','dropped.txt'),'dropped contents');
    await page.locator('.dropzone').scrollIntoViewIfNeeded();
    const cdp=await page.context().newCDPSession(page),box=await page.locator('.dropzone').boundingBox();
    for(const type of ['dragEnter','dragOver','drop'])await cdp.send('Input.dispatchDragEvent',{type,x:box.x+12,y:box.y+12,data:{items:[],files:[temp],dragOperationsMask:1}});
    await verify(rel+'dropped.txt','dropped contents');
    const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jVb8AAAAASUVORK5CYII=';
    for(const kind of ['image','text']){
      await page.locator('#collection').evaluate((el,{kind,png})=>{const d=new DataTransfer();if(kind==='image')d.items.add(new File([Uint8Array.from(atob(png),s=>s.charCodeAt(0))],'D12-image.png',{type:'image/png'}));else d.setData('text/plain','합성 붙여넣기');el.dispatchEvent(new ClipboardEvent('paste',{clipboardData:d,cancelable:true,bubbles:true}));},{kind,png});
      if(kind==='image')await verify('D12-image.png',Buffer.from(png,'base64'));else await verify('붙여넣기.txt','합성 붙여넣기');
    }
    await page.locator('details').filter({has:page.locator('#note')}).locator('summary').click();
    await page.locator('#note-title').fill('D12-note');await page.locator('#note-body').fill('저장한 메모');await page.locator('#note button').click();
    await verify('D12-note.txt','저장한 메모');
    await page.locator('#public-url').fill('https://cosmo.example/synthetic');
    await page.locator('#url-form button').click();await rows.getByText(/저장 당시 사본/).first().waitFor();
    await page.locator('#files').setInputFiles({name:'D12-opaque.unknown',mimeType:'application/octet-stream',buffer:Buffer.from([0,1,2,3,4])});
    await verify('D12-opaque.unknown',Buffer.from([0,1,2,3,4]));
    const observed=[];
    for(const [name,expected] of [['D12-note.txt','ready'],['D12-image.png','partial'],['D12-opaque.unknown','unsupported']]){
      const href=await rows.getByRole('link',{name:name+' · 원본 열기',exact:true}).getAttribute('href');
      const version=href.split('/').pop();
      const deadline=Date.now()+35000;
      let actual;
      do {
        const response=await page.request.get(origin+'/api/v1/collection');
        actual=(await response.json()).files.find(f=>f.version===version)?.extraction;
        if(actual===expected)break;
        if(!['queued','running'].includes(actual))break;
        await new Promise(resolve=>setTimeout(resolve,250));
      }while(Date.now()<deadline);
      assert.equal(actual,expected,name);
      const updated=page.waitForResponse(r=>r.url()===origin+'/api/v1/collection' && r.status()===200);
      await page.locator('#reload-history').click();await updated;
      const matches=page.locator('#history-list > li').filter({has:page.locator('a[href="'+href+'"]')});
      const row=matches.first();
      const state={ready:'본문 추출 완료',partial:'본문 일부 추출',unsupported:'추출 미지원'}[expected];
      await row.getByText(state,{exact:true}).waitFor();
      assert.equal(await matches.count(),await matches.filter({hasText:state}).count());
      observed.push({name,expected,version,captureRows:await matches.count(),stages:await row.locator('.processing-stages li').allInnerTexts()});
    }
    assert.equal(page.url(),origin+'/');assert.deepEqual(external,[]);
    fs.writeFileSync(path.join(dayEvidence('d12'),'intake.json'),JSON.stringify({cases,observed,uploadRequestsForThreeWithRetry:attempt,urlStoredSnapshot:true,external},null,2)+'\n');
  }catch(error){console.error('history diagnostics',await page.locator('#collect-status').innerText(),(await page.locator('#history-list').innerText()).slice(0,300));throw error;}finally{fs.rmSync(temp,{recursive:true,force:true});await browser.close()}
}
run(process.argv[2]).catch(e=>{console.error(e);process.exitCode=1});
