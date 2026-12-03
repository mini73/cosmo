import {dismissDialog} from "./motion.mjs";
import {api} from "./local-api.mjs";
const el=id=>document.getElementById(id), root="/api/v1/retention";
let pending,reviewRequest=0,lastTrash=null,currentRead,pollTimer;
const writing=new Set();
async function run(action){try{await action();}catch(e){el("status").textContent=e.message;}}
function row(list,title,actions,detail,id){
 const li=document.createElement("li");if(id)li.dataset.target=id;const name=document.createElement("strong");name.textContent=title;li.append(name);
 if(detail){const text=document.createElement("small");text.textContent=detail;li.append(text);}
 for(const [name,action] of actions){const b=document.createElement("button");b.type="button";b.textContent=name;b.onclick=event=>{if(event.detail<=1)run(action);};li.append(b);}
 el(list).append(li);
}
async function change(id,action,body={}){
 if(writing.has(id))return;
 writing.add(id);
 const activeBefore=el("active").querySelector('[data-target="'+CSS.escape(id)+'"]');
 const title=activeBefore?.querySelector("strong")?.textContent;
 try{
   let failure,result;
   try{result=await api(root+"/"+id+"/"+action,body);}catch(error){failure=error;}
   if(action==="purge" && result)el("status").textContent=result.state==="done"?"영구 삭제 완료를 확인했습니다.":"영구 삭제가 접수됐습니다. 작업 상태를 확인하고 있습니다.";
   try{await render();}
   catch(error){
     if(action!=="purge")throw error;
     el("status").textContent=(result?"영구 삭제가 접수됐습니다. ":"")+"삭제 작업 상태를 확인하지 못했습니다. 상태 새로고침으로 다시 확인해 주세요.";
     return;
   }
   if(action==="purge"){
     const job=el("jobs").querySelector('[data-target="'+CSS.escape(id)+'"]');
     if(!job){if(failure)throw failure;el("status").textContent="삭제 작업 상태를 확인하지 못했습니다. 상태를 새로고침해 주세요.";return;}
     el("status").textContent=job.dataset.state==="done"?"영구 삭제 완료를 확인했습니다.":"영구 삭제가 접수됐습니다. 삭제 작업에서 진행 상태를 확인할 수 있습니다.";
     return;
   }
   const moved=el("trash").querySelector('[data-target="'+CSS.escape(id)+'"]');
   const restored=el("active").querySelector('[data-target="'+CSS.escape(id)+'"]');
   if(action==="trash" && moved){
     lastTrash=id;
     const undo=el("undo-trash");undo.hidden=false;undo.setAttribute("aria-label",title+" 휴지통 이동 되돌리기");undo.focus();
   }else if(action==="restore" && restored){
     if(lastTrash===id){lastTrash=null;el("undo-trash").hidden=true;}
     restored.querySelector("button")?.focus();
   }
   if(failure){
     if(action==="trash" && moved || action==="restore" && restored){
       el("status").textContent="요청 응답을 받지 못해 저장 상태를 다시 확인했습니다.";
       return;
     }
     throw failure;
   }
   el("status").textContent=action==="trash"?"휴지통으로 옮겼습니다.":"복원했습니다.";
 }finally{writing.delete(id);}
}
async function review(id){
 const number=++reviewRequest;
 const impact=await api(root+"/"+id+"/impact");
 if(number!==reviewRequest || el("review").open)return;
 pending={id,confirmation:impact.confirmation};
 el("heading").textContent=impact.title+" 영구 삭제 확인";
 el("impact").textContent="버전·파생 자료 "+impact.versions+"건 · 답변 "+impact.answers+"건 · 제안 "+impact.proposals+"건 · 보존할 확정 일정 "+impact.confirmed+"건";
 el("review").returnValue="";el("review").showModal();
}
const reviewDialog=el("review");
reviewDialog.querySelector("form").onsubmit=event=>{
 event.preventDefault();
 if(reviewDialog.hasAttribute("data-closing"))return;
 reviewDialog.returnValue=event.submitter?.value==="delete"?"delete":"cancel";
 dismissDialog(reviewDialog);
};
reviewDialog.oncancel=event=>{event.preventDefault();reviewDialog.returnValue="cancel";dismissDialog(reviewDialog);};
el("review").onclose=()=>{if(el("review").returnValue==="delete"&&pending){const {id,confirmation}=pending;run(()=>change(id,"purge",{confirmation}));}pending=null;};
function render(background=false){
 clearTimeout(pollTimer);
 const read=Promise.all([api("/api/v1/map",undefined,{background}),api(root,undefined,{background})]);
 currentRead=read;
 return read.then(([active,deleted])=>{
   if(currentRead!==read)return currentRead;
   displayLists(active,deleted);
 });
}
function displayLists(active,deleted){
 el("active").replaceChildren();el("trash").replaceChildren();el("jobs").replaceChildren();
 const labels={queued:"대기",cleanup:"원본 정리 중",done:"완료"};
 el("active-count").textContent=active.documents.length+"건";
 el("trash-count").textContent=deleted.trash.length+"건";
 for(const j of deleted.jobs){
   row("jobs",j.id+" · "+(labels[j.state]||"상태 확인 필요"),[],null,j.id);
   el("jobs").lastChild.dataset.state=j.state;
 }
 if(deleted.jobs.some(j=>["queued","cleanup"].includes(j.state)) && !document.hidden){
   pollTimer=setTimeout(()=>{if(!document.hidden)run(()=>render(true));},1500);
 }
 for(const f of active.documents)row("active",f.title,[["휴지통으로",()=>change(f.version,"trash")]],f.paths.map(path=>path.join(" › ")).join(" · "),f.version);
 if(!deleted.trash.length){
   const empty=document.createElement("li");empty.className="empty muted";empty.textContent="휴지통이 비어 있습니다.";el("trash").append(empty);
 }
 for(const f of deleted.trash)row("trash",f.title,[["복원",()=>change(f.id,"restore")],["삭제 영향 확인",()=>review(f.id)]],new Date(f.since).toLocaleDateString("ko-KR",{timeZone:"Asia/Seoul"})+" 이동",f.id);
}
el("undo-trash").onclick=()=>{if(lastTrash)run(()=>change(lastTrash,"restore"));};
el("refresh").onclick=()=>run(render);
async function refreshBackup(){
 try{
   const result=await api("/api/v1/backups/latest",undefined,{background:true});
   el("last-backup").textContent=result.date || "없음";
 }catch{el("last-backup").textContent="확인 필요";}
}
document.addEventListener("visibilitychange",()=>{if(!document.hidden)run(()=>render(true));});
el("backup").onclick=()=>run(async()=>{
 el("backup").disabled=true;
 try{const point=await api("/api/v1/backups",{});el("status").textContent="검증된 복구점 · "+point.name;await refreshBackup();}
 finally{el("backup").disabled=false;}
});
run(render);

refreshBackup();
