const {chromium}=require("playwright");
const fs=require("node:fs"),assert=require("node:assert/strict");
(async()=>{
  const browser=await chromium.launch({channel:"chrome",headless:true,args:["--disable-background-networking"]});
  try{
    const page=await browser.newPage();
    await page.goto("http://127.0.0.1:8765/");
    await page.locator("#unlock input").fill(fs.readFileSync("runtime/part2-test-password","utf8"));
    await page.locator("#unlock button[type=submit]").click();
    await page.getByRole("link",{name:"자료 검색"}).click();
    await page.locator("#sample").click();
    await page.getByRole("button",{name:"U001 lecture.pdf",exact:true}).first().click();
    assert.equal(await page.locator("#exact li").count(),3);
    await page.getByRole("button",{name:"정답 지정"}).click();
    await page.getByText("검색 보정을 기록했습니다.").waitFor();
    await page.locator("#open").click();
    await page.waitForURL(/#block-2/);
    assert.match(await page.locator("#block-2").innerText(),/page 2/);
    await page.setViewportSize({width:390,height:800});
    await page.getByText("자료 설명과 사용자 편집",{exact:true}).click();
    await page.getByText("자료 설명과 사용자 편집",{exact:true}).click();
    await page.locator("#back-search").click();
    await page.locator("#preview:not([hidden])").waitFor();
    assert.equal(await page.locator("#q").inputValue(),"WPA2");
    assert.equal(await page.locator("#title").innerText(),"U001 lecture.pdf");
    await page.getByText("근거 AI 질문·전송 설정",{exact:true}).click();
    await page.locator("#question").fill("마감일?");
    await page.locator("#ask").click();
    await page.waitForFunction(()=>document.getElementById("ai-status").textContent.includes("미검증"));
    console.log("Chrome WPA2 3 results, independent preview, feedback, PDF page 2, narrow viewer and preserved return state passed");
  }finally{await browser.close();}
})().catch(e=>{console.error(String(e));process.exitCode=1;});
