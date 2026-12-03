const {chromium}=require("playwright"),fs=require("node:fs"),assert=require("node:assert/strict"),crypto=require("node:crypto");
(async()=>{const b=await chromium.launch({channel:"chrome",headless:true});try{
 const page=await b.newPage();await page.goto("http://127.0.0.1:8765/");await page.locator("#unlock input").fill(fs.readFileSync("runtime/part2-test-password","utf8"));await page.locator("#unlock button[type=submit]").click();await page.getByRole("link",{name:"자료 검색"}).waitFor();
 const ids=Array.from({length:50},(_,i)=>crypto.createHash("md5").update("doc-"+(197*i+1)).digest("hex").replace(/^(........)(....)(....)(....)(............)$/,"$1-$2-$3-$4-$5"));
 const rows=await page.evaluate(async ids=>{
 const out={search:[],map:[],select:[]};
 for(let i=0;i<ids.length;i++){const q="bench"+String(197*i+1).padStart(5,"0");
 for(const [k,path] of [["search","/api/v1/search?q="+q],["map","/api/v1/map"],["select","/api/v1/map/relations/"+ids[i]]]){
 const start=performance.now(),res=await fetch(path),data=await res.json();if(!res.ok||(k==="map"&&data.count!==10000)||(k==="search"&&(!data.results.length||data.semantic_limit)))throw Error("response check "+k);
 out[k].push((performance.now()-start)/1000);}}
 return out;},ids);fs.writeFileSync("runtime/g4-http.json",JSON.stringify(rows));console.log("Chrome loopback fetch + JSON p95 seconds",Object.fromEntries(Object.entries(rows).map(([k,v])=>[k,[...v].sort((a,b)=>a-b)[47]])));
 }finally{await b.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
