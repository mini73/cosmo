// Run only against the separate synthetic part-2 Compose project.
const {chromium}=require("playwright");
const fs=require("node:fs");
const crypto=require("node:crypto");
const {execFileSync}=require("node:child_process");
const assert=require("node:assert/strict");
const compose=["compose","-p","gyeol-part2-test","exec","-T","web-api"];
async function check(page) {
  const base="http://127.0.0.1:8765";
  await page.goto(base);
  const passwordFile="runtime/part2-test-password";
  fs.mkdirSync("runtime",{recursive:true});
  if(!fs.existsSync(passwordFile)){
    const code=execFileSync("docker",[...compose,"python","-m","app.bootstrap","setup-code"],{encoding:"utf8"}).trim();
    const password=crypto.randomBytes(24).toString("hex");
    const res=await page.request.post(base+"/setup",{headers:{Origin:base},data:{code,password}});
    assert.equal(res.status(),200);
    fs.writeFileSync(passwordFile,password,{mode:0o600});
  }
  await page.locator("#unlock input").fill(fs.readFileSync(passwordFile,"utf8"));
  await page.locator("#unlock button[type=submit]").click();
  await page.locator("#files").waitFor();
  for(const name of ["first.txt","second.txt"]){
    await page.locator("#files").setInputFiles({name,mimeType:"text/plain",buffer:Buffer.from(name)});
    await page.getByRole("link",{name:name+" · 원본 열기"}).waitFor();
  }
  await page.getByText("텍스트 입력",{exact:true}).click();
  await page.locator("#note-body").fill("합성 한글 자료");
  await page.locator("#note button").click();
  const note=page.getByRole("link",{name:"메모.txt · 원본 열기"});
  await note.waitFor();
  assert.equal(await (await page.request.get(base+await note.getAttribute("href"))).text(),"합성 한글 자료");
  const root=fs.mkdtempSync(require("node:path").join(require("node:os").tmpdir(),"gyeol-folder-"));
  try {
    fs.mkdirSync(root+"/nested");
    fs.writeFileSync(root+"/nested/one.txt","folder fixture");
    await page.locator("#folder").setInputFiles(root);
    await page.getByRole("link",{name:/nested\/one.txt · 원본 열기/}).waitFor();
    fs.writeFileSync(root+"/nested/dropped.txt","synthetic folder drop");
    const cdp=await page.context().newCDPSession(page);
    const box=await page.locator("#collection h2").boundingBox();
    for(const type of ["dragEnter","dragOver","drop"])
      await cdp.send("Input.dispatchDragEvent",{type,x:box.x+10,y:box.y+10,data:{items:[],files:[root],dragOperationsMask:1}});
    await page.getByRole("link",{name:/nested\/dropped.txt · 원본 열기/}).waitFor();
    assert.equal(fs.readFileSync(root+"/nested/dropped.txt","utf8"),"synthetic folder drop");
  } finally {fs.rmSync(root,{recursive:true});}
  await page.locator("#collection").evaluate(panel=>{
    const data=new DataTransfer();
    const bytes=Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jVb8AAAAASUVORK5CYII="),c=>c.charCodeAt(0));
    data.items.add(new File([bytes],"capture.png",{type:"image/png"}));
    panel.dispatchEvent(new ClipboardEvent("paste",{clipboardData:data,bubbles:true,cancelable:true}));
  });
  await page.getByRole("link",{name:"capture.png · 원본 열기"}).waitFor();
  assert.equal(page.url(),base+"/");
  await page.reload();
  if(!await page.locator("#history").evaluate(node=>node.open)) await page.locator("#history summary").click();
  const row=page.locator("#history-list li").filter({hasText:"eval-000.txt"}).first();
  await row.getByRole("link",{name:/세대 원문 위치/}).click();
  await page.locator("#blocks li").first().waitFor();
  assert.match(await page.locator("#blocks").innerText(),/Room 1000/);
  await page.locator("#blocks li a").first().click();
  assert.match(page.url(),/#block-1$/);
  await page.reload();
  await page.locator("#block-1").waitFor();
  console.log("Chrome: consecutive uploads and Korean note persisted, downloaded and remained on home");
}
(async()=>{
  const browser=await chromium.launch({channel:"chrome",headless:true,args:["--disable-background-networking"]});
  try {await check(await browser.newPage());}finally{await browser.close();}
})().catch(e=>{console.error(String(e));process.exitCode=1;});
