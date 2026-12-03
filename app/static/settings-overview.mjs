import {bindMotionPreference} from "./motion.mjs";
import {api} from "./local-api.mjs";

const el=id=>document.getElementById(id);
let request=0;
function show(id,text,tone=""){
  const node=el(id);
  node.textContent=text;
  node.className=("tag "+tone).trim();
}
async function refresh(){
  const id=++request;
  try{
    const state=await api("/api/v1/assistant/state");
    if(id!==request)return;
    show("owner-state","잠금 해제됨","solid ok");
    if(!state.connection_known)show("account-state","확인 불가","warn");
    else if(!state.connected)show("account-state","미연결");
    else if(state.plan_granted)show("account-state","구독 연결됨","solid ok");
    else show("account-state","구독 권한 없음","warn");
    show("permission-state",state.saved_grants?"개별 허용 "+state.saved_grants+"건":"기본 차단",state.saved_grants?"solid ok":"warn");
    show("inference-state",state.paused?"일시 정지":state.wait?"대기 중":"호출 차단","warn");
    el("inference-detail").textContent=state.message+" · 전송 "+state.dispatches+"회";
  }catch(error){
    if(id!==request)return;
    panel.open=false;documents.replaceChildren();
    show("owner-state",error.status===401?"잠김":"확인 불가","warn");
    el("inference-detail").textContent="";
    for(const field of ["account-state","permission-state","inference-state"]){
      show(field,error.status===401?"잠금 해제 후 확인":"확인 불가","warn");
    }
  }
}
const documents=el("permission-documents"),panel=el("document-permissions");
panel.ontoggle=async()=>{
  if(!panel.open){documents.replaceChildren();return;}
  documents.textContent="확인 중";
  try{
    const map=await api("/api/v1/map");
    if(!panel.open)return;
    const links=map.documents.filter(d=>!d.link && d.generation>0).map(d=>{
      const li=document.createElement("li"),a=document.createElement("a");
      a.href="/static/evidence.html?"+new URLSearchParams({version:d.version,generation:d.generation})+"#permission";
      a.textContent=d.title+" · "+d.generation+"세대";li.append(a);return li;
    });
    documents.replaceChildren(...links);
    if(!links.length)documents.textContent="권한을 설정할 추출 자료가 없습니다.";
  }catch(error){documents.textContent=error.message;}
};
window.addEventListener("pageshow",()=>{panel.open=false;documents.replaceChildren();refresh();});
window.addEventListener("focus",refresh);

const sectionLinks=document.querySelectorAll(".settings-sections a");
function selectSection(){
  const selected=[...sectionLinks].find(link=>link.hash===location.hash)||sectionLinks[0];
  for(const link of sectionLinks){
    if(link===selected)link.setAttribute("aria-current","page");
    else link.removeAttribute("aria-current");
  }
  for(const section of document.querySelectorAll("[data-settings]"))section.hidden="#"+section.dataset.settings!==selected.hash;
}
selectSection();
window.addEventListener("hashchange",selectSection);
bindMotionPreference([el("settings-motion"),el("accessibility-motion")]);
