const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const {openTrial}=require('./browser.cjs');
const [folder,out]=process.argv.slice(2);
(async()=>{
  const {browser,page,origin,fixtures,external}=await openTrial(folder);
  const L=s=>page.locator(s),proof={};
  async function upload(name,bytes){
    await page.goto(origin);await L('#collection').waitFor();
    await L('#files').setInputFiles({name,mimeType:'application/octet-stream',buffer:bytes});
    const a=L('#collected a[href*="/originals/"]').first();await a.waitFor();return (await a.getAttribute('href')).split('/').pop();
  }
  async function evidence(v){
    for(let n=0;n<160;n++){
      const r=await page.request.get(origin+'/api/v1/extractions/'+v+'/1');
      if(r.ok()){await page.goto(origin+'/static/evidence.html?version='+v+'&generation=1');await L('#blocks li').first().waitFor();return;}
      await new Promise(r=>setTimeout(r,250));
    }
    throw Error('No extracted blocks');
  }
  try{
    await page.goto(origin);await L('#collection').waitFor();await L('#public-url').fill('https://cosmo.example/synthetic');
    await L('#url-form button').click();const row=L('#collected li').first();const link=row.getByRole('link',{name:'저장 당시 사본'});
    await link.first().waitFor();const first=await link.first().getAttribute('href');
    await row.getByRole('button',{name:'본문 다시 수집'}).click();await link.nth(1).waitFor();const next=await link.nth(1).getAttribute('href');
    assert.ok(next.split('/').slice(0,-1).join('/')===first.split('/').slice(0,-1).join('/'));assert.notEqual(first,next);
    const literal='D23 <em>표시할 메모</em>';
    await row.getByRole('textbox',{name:'링크 보충 텍스트'}).fill(literal);
    const note=page.waitForResponse(r=>r.url().endsWith('/notes')&&r.request().method()==='POST');await row.getByRole('button',{name:'보충 텍스트 저장'}).click();assert.ok((await note).ok());
    const snapshot=page.waitForEvent('download');await link.nth(1).click();const downloaded=await snapshot;assert.equal(new URL(downloaded.url()).pathname,next);assert.match(fs.readFileSync(await downloaded.path(),'utf8'),/Fixture only/);
    proof.urlCopies=[first,next];proof.noteAccepted=true;
    const original=Buffer.from(literal+'\nD23 conditional rendering'),v=await upload('D23-literal.txt',original);
    await evidence(v);assert.ok((await L('#blocks').innerText()).includes(literal));assert.equal(await L('#blocks em').count(),0);proof.literalTextPreserved=true;
    const archive=execFileSync('python3',['-c',"import io,sys,zipfile; b=io.BytesIO(); z=zipfile.ZipFile(b,'w');z.writestr('sample/member.txt','D23 member original');z.close();sys.stdout.buffer.write(b.getvalue())"]);
    const zip=await upload('D23-members.zip',archive);await evidence(zip);
    const member=page.getByRole('link',{name:'내부 원본 내려받기'}).first(),memberDownload=page.waitForEvent('download');await member.click();
    assert.equal(fs.readFileSync(await(await memberDownload).path(),'utf8'),'D23 member original');
    const collect=page.getByRole('button',{name:'이 항목을 별도 자료로 수집'});await collect.first().click();
    await page.getByRole('button',{name:'수집 완료'}).waitFor();proof.archiveMemberRetrieved=true;
    const png=await upload('D23-region.png',fs.readFileSync(path.join(__dirname,'../../generated/eval-008.png')));
    await evidence(png);await page.getByRole('button',{name:'원문 영역 열기'}).first().click();
    await page.waitForFunction(()=>document.querySelector('#blocks img')?.naturalWidth>0);proof.highlightedRegion=true;
    await page.goto(origin+'/static/brief.html');await L('#local-tools > summary').click();await L('#local-tools details > summary').click();
    for(const button of await L('#starters button').all()){
      const q=await button.innerText();await button.click();assert.equal(await L('#question').inputValue(),q);
    }
    assert.equal(await L('#starters button').count(),3);proof.promptStarters=3;
    await page.goto(origin);await L('#collection').waitFor();
    let release,entered;const pending=new Promise(r=>release=r),started=new Promise(r=>entered=r);
    await page.route('**/api/v1/batches/*/files/*',async r=>{entered();await pending;await r.abort().catch(()=>{});},{times:1});
    const bytes=Buffer.from('D23 interrupted upload '+Date.now());
    await L('#files').setInputFiles({name:'D23-abort.txt',mimeType:'text/plain',buffer:bytes});await started;
    await page.getByRole('button',{name:'파일 전송 중단'}).click();release();await page.getByRole('button',{name:'이 파일 다시 저장'}).click();
    const retried=L('#collected a[href*="/originals/"]').first();await retried.waitFor();
    assert.deepEqual(await(await page.request.get(origin+await retried.getAttribute('href'))).body(),bytes);
    proof.cancelledUploadRetried=true;
    const cfg=JSON.parse(fs.readFileSync(path.join(folder,'trial.json')));assert.match(cfg.project,/^cosmo-a-[0-9a-f]{16}$/);
    const parser=cfg.project+'-parser-1';execFileSync('docker',['pause',parser]);
    try{
      const body=Buffer.from('D23 extraction retry '+Date.now());
      const task=await upload('D23-job.txt',body);
      const list=L('#history-list > li').filter({has:L('a[href="/api/v1/originals/'+task+'"]')}).first();
      const state=async()=>{const records=await(await page.request.get(origin+'/api/v1/collection')).json();return records.files.find(r=>r.version===task)?.extraction};
      const reload=async()=>{await L('#reload-history').click();};
      await reload();await list.getByRole('button',{name:'추출 취소 (원본 보존)'}).click();
      await list.getByRole('button',{name:'추출 재시도'}).waitFor();assert.equal(await state(),'cancelled');
      await list.getByRole('button',{name:'추출 재시도'}).click();const trash=list.getByRole('button',{name:'취소하고 이 버전을 휴지통으로'});await trash.waitFor();
      await trash.click();await page.locator('.action-confirm').getByText('취소',{exact:true}).click();assert.ok(['queued','running'].includes(await state()));
      await trash.click();
      const cancellation=page.waitForResponse(r=>r.url().endsWith('/extractions/'+task+'/cancel')&&r.request().method()==='POST');
      await page.locator('.action-confirm').getByText('휴지통으로 이동',{exact:true}).click();
      assert.ok((await cancellation).ok());
      await page.goto(origin+'/static/retention.html');const restore=L('#trash [data-target="'+task+'"]').getByRole('button',{name:'복원'});
      await restore.click();await L('#active [data-target="'+task+'"]').waitFor();
      assert.deepEqual(await(await page.request.get(origin+'/api/v1/originals/'+task)).body(),body);
      proof.extractionCancelledRetriedAndRestored=true;
    }finally{execFileSync('docker',['unpause',parser]);}
    assert.deepEqual(external,[]);fs.writeFileSync(path.join(out,'conditional.json'),JSON.stringify({proof,external},null,2)+'\n');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
