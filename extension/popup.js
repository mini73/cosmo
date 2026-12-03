const el = id => document.getElementById(id);
const home = "http://127.0.0.1:8765/";
const captureKey=crypto.randomUUID();
let ready=false,sending=false,stored=false,checkNumber=0;
el("cancel").onclick=()=>window.close();
async function homeTabs(){
  return (await chrome.tabs.query({url:"http://127.0.0.1/*"})).filter(tab=>tab.url.split("#")[0]===home);
}
el("open-home").onclick=async()=>{
  const [tab]=await homeTabs();
  if(tab){await chrome.windows.update(tab.windowId,{focused:true});await chrome.tabs.update(tab.id,{active:true});}
  else await chrome.tabs.create({url:home});
};
async function checkHome(){
  const number=++checkNumber;
  el("send").disabled=true;
  try{
    const tabs=await homeTabs();
    let label="Cosmo 홈을 열어 주세요.",unlocked=false;
    if(tabs.length===1){
      const [{result}]=await chrome.scripting.executeScript({target:{tabId:tabs[0].id},args:[home],
        func:async expected=>location.href.split("#")[0]===expected?(await fetch("/api/v1/status")).status:0});
      unlocked=result===200;
      label=unlocked?"잠금 해제됨":result===401?"잠김 · Cosmo에서 잠금을 풀어 주세요.":"연결 상태 확인 불가";
    }else if(tabs.length>1)label="Cosmo 홈을 한 탭만 열어 주세요.";
    if(number!==checkNumber)return;
    el("lock-state").textContent=label;el("open-home").hidden=unlocked;
    el("send").disabled=!ready || !unlocked || sending || stored;
  }catch{
    if(number===checkNumber){el("lock-state").textContent="연결 상태 확인 불가";el("open-home").hidden=false;}
  }
}
async function preview(){
  const key=location.hash.slice(1);
  try{
    const result=await chrome.runtime.sendMessage({key});
    if(!result || result.error)throw Error(result?.error || "선택 내용이 만료되었습니다. 원래 탭에서 다시 열어 주세요.");
    el("page-title").textContent=result.title||"";
    el("url").value=result.url;el("excerpt").value=result.text;ready=true;
  }finally{history.replaceState(null,"",location.pathname);await checkHome();}
}
el("send").onclick=async()=>{
  if(!ready || sending || stored)return;
  sending=true;el("send").disabled=true;
  try{
    const targets=await homeTabs();
    if(targets.length!==1)throw Error("Cosmo 홈 한 개를 열고 잠금을 해제해 주세요.");
    const [{result}]=await chrome.scripting.executeScript({target:{tabId:targets[0].id},
      args:[home,el("url").value,el("excerpt").value,captureKey],func:async(expected,url,text,key)=>{
        if(location.href.split("#")[0]!==expected || !document.querySelector("#collection:not([hidden])"))
          throw Error("Cosmo에서 잠금을 해제해 주세요.");
        const status=await fetch("/api/v1/status");
        if(!status.ok)throw Error("Cosmo 잠금 상태를 확인해 주세요.");
        const token=(await status.json()).csrf;
        const file=new File([url,"\n\n",text],"브라우저 공유.txt",{type:"text/plain"});
        const hex=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",await file.arrayBuffer())),
          b=>b.toString(16).padStart(2,"0")).join("");
        const headers={"Content-Type":"application/json","X-CSRF-Token":token};
        const batch=await fetch("/api/v1/batches",{method:"POST",headers,
          body:JSON.stringify({key,files:[{key:"page",name:file.name,sha256:hex,size:file.size}]})});
        if(!batch.ok)throw Error("수집 요청을 등록하지 못했습니다.");
        headers["Content-Type"]="application/octet-stream";
        return (await fetch("/api/v1/batches/"+key+"/files/page",{method:"POST",headers,body:file})).ok;
      }});
    stored=result===true;
    el("status").textContent=stored?"원본 저장됨 · 본문 추출은 Cosmo에서 확인하세요.":"저장 결과를 확인할 수 없습니다. Cosmo의 보관 자료를 확인해 주세요.";
  }catch(e){el("status").textContent=e.message;}
  finally{sending=false;await checkHome();}
};
window.addEventListener("focus",checkHome);
preview().catch(e=>{el("status").textContent=e.message;});
