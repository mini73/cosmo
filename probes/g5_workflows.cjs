const {chromium}=require("playwright");
const {execFileSync}=require("node:child_process");
const fs=require("node:fs"),assert=require("node:assert/strict"),crypto=require("node:crypto");
const base="http://127.0.0.1:8765";
function zip(entries){
  return execFileSync("python3",["-c","import sys,json,io,zipfile\nb=io.BytesIO()\nwith zipfile.ZipFile(b,'w') as z:\n for k,v in json.load(sys.stdin).items():z.writestr(k,v)\nsys.stdout.buffer.write(b.getvalue())"],{input:JSON.stringify(entries)});
}
(async()=>{
  const b=await chromium.launch({channel:"chrome",headless:true});
  try{
    const p=await b.newPage();
    p.on("response",async res=>{if(res.url().includes("/api/") && res.status()>=400)console.log(res.status(),new URL(res.url()).pathname,(await res.text().catch(()=>"")).slice(0,100));});
    p.on("pageerror",e=>console.log("browser error",e.message));
    await p.goto(base);await p.locator("#unlock input").fill(fs.readFileSync("runtime/part2-test-password","utf8"));
    await p.locator("#unlock button[type=submit]").click();await p.locator("#collection:not([hidden])").waitFor();
    const list=async()=> (await (await p.request.get(base+"/api/v1/collection")).json()).files;
    const token=crypto.randomUUID();
    async function ingest(ext,buffer){
      await p.goto(base);await p.locator("#collection:not([hidden])").waitFor();const name=token+"."+ext;
      await p.locator("#files").setInputFiles({name,mimeType:"application/octet-stream",buffer});
      await p.getByText(name+" 저장 완료").waitFor();
      let row;
      for(let i=0;i<120;i++){
        row=(await list()).find(r=>r.name===name);
        if(row?.extraction==="ready") break;
        await new Promise(resolve=>setTimeout(resolve,250));
      }
      assert.equal(row?.extraction,"ready",ext+" extraction state");
      assert.deepEqual(await (await p.request.get(base+"/api/v1/originals/"+row.version)).body(),buffer);
      await p.goto(base+"/static/evidence.html?version="+row.version+"&generation="+row.generation);
      await p.locator("#blocks li").first().waitFor({timeout:10000}).catch(async e=>{throw Error(ext+" "+await p.locator("#limits").innerText()+" "+e.message);});return row;
    }
    const mobile=Buffer.from(JSON.stringify({format:"gyeol-share-1",title:"합성",url:"https://fixture.invalid/"+token,text:"공유한 본문"}));
    await ingest("gyeolshare",mobile);assert.match(await p.locator("#blocks").innerText(),/공유한 본문/);
    const archive=await ingest("zip",zip({"folder/item.txt":"ZIP "+token}));
    await p.getByRole("button",{name:"이 항목을 별도 자료로 수집"}).click();
    await p.getByRole("button",{name:"수집 완료"}).waitFor();
    const member=(await list()).find(r=>r.path===archive.version+"/folder/item.txt");
    assert.ok(member);assert.equal(await (await p.request.get(base+"/api/v1/originals/"+member.version)).text(),"ZIP "+token);
    const raw=zip({"word/document.xml":'<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>'+token+'</w:t></w:r></w:p></w:body></w:document>'});
    const word=await ingest("docx",raw),count=(await list()).length;
    await p.getByText("Office 사본 편집").click();
    async function preview(){
      await p.getByLabel("교체할 원문").fill(token);await p.getByLabel("새 값",{exact:true}).fill("검토 완료");
      await p.getByRole("button",{name:"차이 미리보기"}).click();await p.getByText(token+" → 검토 완료").waitFor();
    }
    await preview();await p.locator("#word-cancel").click();assert.equal((await list()).length,count);
    await preview();await p.locator("#word-apply").click();await p.getByText("새 버전을 저장했습니다.").waitFor();
    assert.equal((await list()).length,count+1);assert.deepEqual(await (await p.request.get(base+"/api/v1/originals/"+word.version)).body(),raw);
    console.log("Chrome mobile bundle, ZIP child source and bytes, Word preview/cancel/approval and unchanged original passed");
  }finally{await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
