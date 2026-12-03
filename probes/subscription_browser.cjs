const {chromium}=require("playwright"),fs=require("node:fs"),assert=require("node:assert/strict");
(async()=>{
  const browser=await chromium.launch({channel:"chrome",headless:true});
  try {
    const p=await browser.newPage(),base="http://127.0.0.1:8765";
    await p.goto(base);await p.locator("#unlock input").fill(fs.readFileSync("runtime/part2-test-password","utf8"));
    await p.locator("#unlock button[type=submit]").click();await p.locator("#collection:not([hidden])").waitFor();
    const before=await (await p.request.get(base+"/api/v1/assistant/state")).json();
    await p.locator("#subscription summary").click();
    await p.getByText("계정 미연결",{exact:true}).waitFor();
    let authorization;
    await p.route("https://auth.openai.com/**",async route=>{
      authorization=new URL(route.request().url());await route.fulfill({body:"Synthetic consent screen"});
    });
    await p.locator("#subscription-start").click();
    await p.waitForURL("https://auth.openai.com/**");
    assert.equal(authorization.searchParams.get("code_challenge_method"),"S256");
    assert.match(authorization.searchParams.get("scope"),/chatgpt.tokens.use.direct/);
    const callback=new URL(authorization.searchParams.get("redirect_uri"));
    callback.searchParams.set("state",authorization.searchParams.get("state"));callback.searchParams.set("error","access_denied");
    await p.goto(callback.href);await p.getByText("로그인이 취소되었습니다.").waitFor();
    assert.equal(new URL(p.url()).search,"");
    const after=await (await p.request.get(base+"/api/v1/assistant/state")).json();
    assert.equal(after.dispatches,before.dispatches);assert.equal(after.connected,false);
    console.log("Real discovery, owner UI, official authorization URL, cancelled callback, URL cleanup, unchanged dispatches passed.");
  } finally {await browser.close();}
})().catch(e=>{console.error(e.message.replace(/https?:\/\/\S+/g,"[address]"));process.exitCode=1;});
