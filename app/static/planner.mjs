import {preparedCount,orderAssignments,savePreparation} from "./assignment-review.mjs";
import {confirmAction} from "./confirm-action.mjs";
import {datePicker,timePicker} from "./pickers.mjs";
import {dismissDialog} from "./motion.mjs";
import {api} from "./local-api.mjs";
import {pendingProposals,localQuestionAllowed,nextDeadline,approvalResult} from "./planner-overview.mjs";
const generationFilter=new URLSearchParams(location.search).get("generation");
const sourceFilter=new URLSearchParams(location.search).get("source");
let requestedProposal=new URLSearchParams(location.search).get("proposal");
const showAllPending=new URLSearchParams(location.search).get("view")==="pending";
const root="/api/v1/planner", el=id=>document.getElementById(id);
const brief=document.querySelector("main").dataset.page==="brief", modal=el("editor");
modal.addEventListener("cancel", event=>{event.preventDefault();if(modal.getAttribute("aria-busy")!=="true")dismissDialog(modal);});
modal.addEventListener("click",event=>{
 if(modal.dataset.closing!==undefined || modal.getAttribute("aria-busy")==="true"){event.preventDefault();event.stopImmediatePropagation();}
},true);
const state=history.state?.planner||{}, status=t=>el("status").textContent=t;
let data,requestNumber=0,refreshTimer,plannerReady=false,sendingQuestion=false,refreshOpenReview;
const domains=["공부","과제","업무","개인"], kinds={task:"할 일",event:"일정",deadline:"마감"};
const states={discovered:"승인 대기",held:"보류",rejected:"거절",approved:"승인"};
function tag(name,text){const node=document.createElement(name);if(text!=null)node.textContent=text;return node;}
function button(text,fn){const b=tag("button",text);b.type="button";b.onclick=()=>Promise.resolve().then(fn).catch(e=>status(e.message));return b;}
function option(values,selected){const s=tag("select");for(const [value,text] of Object.entries(values))s.add(new Option(text,value));s.value=selected;return s;}
function remember(){history.replaceState({planner:state},"");}
function dateAt(day,months=0,days=0){const [y,m,d]=day.split("-").map(Number);return new Date(Date.UTC(y,m-1+months,d+days)).toISOString().slice(0,10);}
function selectDate(day){
 const returnToDate=document.activeElement?.closest("#grid, #upcoming");
 state.day=day;remember();render();
 if(returnToDate)el("grid").querySelector('[aria-pressed="true"]')?.focus({preventScroll:true});
}
function section(parent,text){const row=tag("div");row.className="entry";row.append(tag("strong",text)," ");parent.append(row);return row;}
function evidence(p, reviewing=false){
  const group=document.createDocumentFragment();
  for(const ref of p.references?.length ? p.references : [null]){
    if(!ref){group.append(tag("span","정확한 원문 위치 확인 필요"));continue;}
    if(reviewing)group.append(tag("blockquote",ref.quote));
    const link=tag("a","원문 근거 열기");
    const params=new URLSearchParams({version:p.version,generation:p.generation});
    if(reviewing){
      params.set("review","1");
      link.target="_blank";
      link.rel="noopener";
      link.textContent+=" (새 탭)";
    }
    link.href="/static/evidence.html?"+params+"#block-"+ref.block;
    group.append(tag("span",(data.sources.find(s=>s.version===p.version)?.title || "원문")+" · "),link,tag("span"," · "+(ref.page!=null?ref.page+"쪽 · ":"")+"블록 "+ref.block+" "));
  }
  return group;
}
function syncChat(){
 const domain=state.domain||"전체",source=data?.sources.find(s=>s.version===state.source);
 const allowed=localQuestionAllowed(domain,source);
 el("chat").querySelector("[type=submit]").disabled=!plannerReady || sendingQuestion || !allowed;
 el("question-reason").textContent=domain==="전체"?"질문할 분야를 선택해 주세요. 작성한 질문은 유지됩니다.":source && !source.allowed?"선택한 자료는 로컬 검토가 허용되지 않았습니다.":"외부 전송 없이 PC에 저장된 자료와 일정을 확인합니다.";
}
function loadState(value,text){
 if(!brief)return;
 plannerReady=value==="ready";
 el("planner-load").textContent=text;
 el("planner-retry").hidden=value!=="error";
 document.querySelector("main").dataset.load=value;
 for(const id of ["proposals","past-proposals","items","messages","source","permit"])el(id).inert=!plannerReady;
 syncChat();
}
async function reload(background=false){
 const n=++requestNumber;
 if(!data || !plannerReady)loadState("loading","Lens 제안과 일정을 불러오는 중입니다.");
 let result;
 try{result=await api(root,undefined,{background});}
 catch(error){
   if(n!==requestNumber)return;
   loadState("error","Lens 조회 실패 · "+error.message+(data?" · 아래는 이전 조회 결과입니다.":""));
   throw error;
 }
 if(n!==requestNumber)return;
 const previous=data;
 data=result;
 if(!state.day){
   const day=new URLSearchParams(location.search).get("day");
   state.day=day && /^\d{4}-\d{2}-\d{2}$/.test(day) && new Date(day+"T00:00:00Z").toJSON()?.slice(0,10)===day ? day : data.today;
 }
 loadState("ready","");render();clearTimeout(refreshTimer);
 if(brief && requestedProposal){
   const proposal=data.proposals.find(p=>p.id===requestedProposal);
   requestedProposal=null;
   if(proposal){
     const row=document.querySelector('[data-proposal="'+CSS.escape(proposal.id)+'"]');
     if(row){
       if(row.closest("#review-history"))el("review-history").open=true;
       row.scrollIntoView({block:"center"});
       row.querySelector("button[data-review]")?.click();
     }else if(proposal.state==="approved")status("이미 내부 달력에 승인한 일정입니다.");
   }
 }
 if(brief && previous){
   const known=new Set(previous.proposals.map(p=>p.id));
   const denied=new Set(previous.sources.filter(s=>!s.allowed).map(s=>s.version));
   for(const proposal of result.proposals){
     if(proposal.state!=="discovered" || known.has(proposal.id) || denied.has(proposal.version))continue;
     el("proposals").querySelector('[data-proposal="'+CSS.escape(proposal.id)+'"]')?.classList.add("new-proposal");
   }
 }
 if(data.sources.some(s=>s.processing))refreshTimer=setTimeout(refreshProcessing,1500);
}

function reportReadFailure(error){
 if(!brief)status(error.message);
}
function refreshProcessing(){
 if(modal.matches(":modal")||document.hidden){refreshTimer=setTimeout(refreshProcessing,1500);return;}
 reload(true).catch(reportReadFailure);
}
async function change(path,body){const result=await api(root+path,body);await reload();return result;}
function review(p,target,inPendingList=target===el("proposals")){
 const row=section(target,p.draft.title+" · "+states[p.state]);
 row.dataset.state=p.state;row.dataset.proposal=p.id;
 const observation=tag("span");observation.className="lens-observation";row.prepend(observation);
 const icon=tag("img");icon.src="/static/icons/lens.svg";icon.alt="Lens";icon.width=22;icon.height=22;observation.append(icon);
 if(p.state!=="discovered"){
   const badge=tag("span",p.state==="approved"?"✓":p.state==="held"?"Ⅱ":"×");
   badge.className="lens-state-symbol";badge.setAttribute("aria-label",states[p.state]);observation.append(badge);
 }
 if(brief){
   observation.append(p.draft.domain+" · "+(kinds[p.draft.kind]||"유형 미확인"));
   const raw=(p.facts.dates||[]).map(d=>d.raw).filter(Boolean).join(", ");
   const date=p.draft.date || (p.needs_confirmed_date?(raw?raw+" · ":"")+"연도 확인 필요":"날짜 미정");
   const facts=tag("p",[date,p.facts.reason].filter(Boolean).join(" · "));facts.className="proposal-facts";row.append(facts);
 }
 row.append(evidence(p)," ");
 for(const source of p.related || []){const link=tag("a","관련 문서 · "+source.title);link.href="/api/v1/originals/"+source.version;row.append(link," ");}
 if(p.state==="approved"){if(p.item_removed)row.append(tag("span","일정에서 제거됨"));return;}
 if(p.state==="discovered"){
   const open=button("검토",()=>edit(p,null,open));open.dataset.review=p.id;
   if(brief && inPendingList && p.needs_confirmed_date){
     open.setAttribute("aria-expanded","false");open.setAttribute("aria-controls","editor");
   }
   row.append(open,button("보류",()=>act("hold")));
 }
 row.append(p.state==="rejected"?button("재검토",()=>act("revisit")):button("거절",()=>act("reject")));
 if(p.state==="held")row.append(button("재검토",()=>act("revisit")));
 function act(action){return change("/proposals/"+p.id+"/"+action,{revision:p.revision});}
}
function itemRow(item,target){
 const f=item.fields,row=section(target,f.title);
 row.dataset.state="confirmed";row.dataset.item=item.id;
 row.append(tag("p",[f.done?"완료":"진행 중",f.date||"날짜 미정",f.start].filter(Boolean).join(" · ")));
 const details=tag("details"),summary=tag("summary","상세");
 details.append(summary,tag("p",(item.proposal?"승인으로 추가":"직접 추가")+" · "+kinds[f.kind]+(f.end?" · 종료 "+f.end:"")));
 if(item.source_deleted)details.append("근거 자료 영구 삭제");
 const p=data.proposals.find(p=>p.id===item.proposal);if(p)details.append(evidence(p));
 if(item.proposal)details.append(button("일정에서 제거",()=>removeApproved(item)));
 if(brief){
   const name=row.querySelector("strong"),meta=row.querySelector("p"),line=tag("div"),kind=tag("i");
   kind.className="kind "+f.kind;kind.setAttribute("aria-label",kinds[f.kind]);line.className="item-line";
   const calendar=tag("a","일정");calendar.href="/static/calendar.html?day="+encodeURIComponent(f.date||data.today);
   line.append(kind,name,calendar);row.prepend(line);meta.className="item-meta";
   details.append(button("편집",()=>edit(null,item)));row.append(details);
 }else row.append(details,button("편집",()=>edit(null,item)));
}
async function removeApproved(item){
 const accepted=await confirmAction(item.fields.title+"을 일정에서 제거할까요? 원본 자료와 승인 기록은 남습니다.","제거");
 if(accepted)await change("/items/"+item.id+"/remove",{revision:item.revision});
 return accepted;

}
const pendingChecks=new Set();
function showTaskSource(item){
 const panel=el("task-source"),target=el("task-excerpt"),close=el("close-task-source");
 target.replaceChildren();
 close.hidden=!item;
 state.sourceTask=item?.id||null;
 if(!item){
   target.textContent="카드의 ‘원문’을 누르면 과제 공지를 여기서 확인합니다. 닫으면 보던 카드로 돌아갑니다.";
   return;
 }
 const proposal=data.proposals.find(p=>p.id===item.proposal);
 target.append(tag("b",item.fields.title));
 if(proposal?.references?.length)target.append(evidence(proposal,true));
 else target.append(tag("p","연결된 과제 원문이 없습니다."));
 close.onclick=()=>{
   showTaskSource(null);
   el("items").querySelector('[data-item="'+CSS.escape(item.id)+'"] .source-open')?.focus();
 };
}
function assignmentRow(item,target){
 const fields=item.fields, count=preparedCount(item);
 const row=tag("article");target.append(row);
 row.dataset.item=item.id;row.tabIndex=-1;row.className="entry assignment-card";
 const days=fields.date?(Date.parse(fields.date)-Date.parse(data.today))/86400000:null;
 const due=days===null?"날짜 미정":days===0?"오늘":days>0?"D-"+days:"기한 "+(-days)+"일 지남";
 const head=tag("div"),body=tag("div"),checks=tag("div");
 head.className="assignment-head";body.className="task-body";body.id="checks-"+item.id;
 const toggle=button("",()=>{
   body.hidden=!body.hidden;state.openTasks??={};state.openTasks[item.id]=!body.hidden;
   toggle.setAttribute("aria-expanded",String(!body.hidden));remember();
 });
 toggle.className="task-toggle";toggle.setAttribute("aria-controls",body.id);
 body.hidden=!(state.openTasks?.[item.id]??(target.firstElementChild===row));
 toggle.setAttribute("aria-expanded",String(!body.hidden));
 const progress=tag("span");progress.className="assignment-progress";
 progress.append(tag("b",due));
 for(let n=0;n<count.total;n++){
   const segment=tag("i");segment.className=n<count.ready?"prep-segment on":"prep-segment";segment.ariaHidden="true";progress.append(segment);
 }
 progress.append(tag("span",count.total?"준비 "+count.ready+"/"+count.total:"제출물 없음"));
 const sourceButton=button("원문",()=>{showTaskSource(item);el("close-task-source").focus();});
 sourceButton.className="source-open";sourceButton.setAttribute("aria-label",fields.title+" 원문");
 toggle.append(tag("strong",fields.title),progress);
 head.append(toggle,sourceButton);row.append(head,body);body.append(checks);
 checks.inert=pendingChecks.has(item.id);
 for(const [index,entry] of (fields.checks??[]).entries()){
   const label=tag("label");
   const input=tag("input");input.type="checkbox";input.checked=entry.done;
   label.className="check";label.append(input,entry.text);checks.append(label);
   input.onchange=async()=>{
     const desired=input.checked;
     input.checked=entry.done;
     if(pendingChecks.has(item.id))return;
     pendingChecks.add(item.id);checks.inert=true;
     checks.setAttribute("aria-busy","true");
     try{
       await savePreparation(item,index,desired,change);
       const resultRow=el("items").querySelector('[data-item="'+CSS.escape(item.id)+'"]');
       if(resultRow){
         const mark=tag("span","✓");mark.className="prepare-saved";mark.setAttribute("role","status");
         mark.setAttribute("aria-label","저장했습니다");resultRow.append(mark);setTimeout(()=>mark.remove(),1400);
       }
     }catch(error){
       status(error.status===409?"저장되지 않았습니다. 최신 상태를 확인해 주세요.":error.message);
       await reload(true).catch(reportReadFailure);
     }finally{
       pendingChecks.delete(item.id);checks.inert=false;checks.removeAttribute("aria-busy");
       const updated=el("items").querySelector('[data-item="'+CSS.escape(item.id)+'"]');
       const checkGroup=updated?.querySelector('.check')?.parentElement;
       if(checkGroup)checkGroup.inert=false;
       updated?.querySelectorAll('input[type="checkbox"]')[index]?.focus({preventScroll:true});
     }
   };
 }
 body.append(button("제출물 추가 · 편집",()=>edit(null,item)));

}
function render(){
 if(!data)return;
 const focused=document.activeElement;
 const focusGroup=focused.closest("#proposals,#past-proposals,#messages")?.id;
 const focusReview=focused.dataset.review;
 const pending=pendingProposals(data);
 if(brief){
  const domain=state.domain||"전체";el("domain").value=domain;
  for(const tab of el("domain-tabs").children)tab.setAttribute("aria-pressed",String(tab.dataset.domain===domain));
  const preview=el("domain-preview"),sceneName=({"공부":"study","업무":"work","개인":"personal"})[domain];
  preview.hidden=!sceneName;
  if(sceneName){
    preview.querySelector("img").src="/static/brand/lens-"+sceneName+".svg";
    preview.querySelector("h2").textContent=domain+" 공간";
  }
  document.querySelector(".lens-confirmed").hidden=Boolean(sceneName);
  const tools=el("lens-tools");
  if(tools.dataset.domain!==domain){
    tools.open=domain==="전체" || Boolean(sourceFilter || requestedProposal || showAllPending);
    tools.dataset.domain=domain;
  }
  const inDomain=value=>domain==="전체" || value===domain;
  const items=data.items.filter(i=>inDomain(i.fields.domain));
  document.querySelector(".lens-layout").dataset.domain=domain;
  el("assignment-head").hidden=domain!=="과제";
  el("task-source").hidden=domain!=="과제";
  if(domain==="과제")showTaskSource(items.find(i=>i.id===state.sourceTask));
  const next=dateAt(data.today,0,7),open=items.filter(i=>!i.fields.done);
  const dueSoon=open.filter(i=>i.fields.kind==="deadline" && i.fields.date>=data.today && i.fields.date<=next);
  const deadline=nextDeadline(dueSoon,data.today);
  el("confirmed-count").textContent=String(items.length);
  el("done-count").textContent=String(items.length-open.length);
  el("deadline-number").textContent=String(dueSoon.length);
  el("due-days").textContent=deadline?(deadline.days?"D-"+deadline.days:"오늘"):"—";
  el("deadline-label").textContent=deadline?.title||"없음";
  el("summary").textContent="확정 항목 · 오늘부터 7일";
  el("items-heading").textContent=domain==="과제"?"과제 제출 전 점검":"다가오는 일";
  const shortcut=el("assignment-shortcut");
  const nearest=deadline && items.find(i=>i.fields.kind==="deadline" && !i.fields.done && i.fields.date===deadline.date && i.fields.title===deadline.title);
  shortcut.hidden=!(domain==="전체" && nearest?.fields.domain==="과제");
  if(!shortcut.hidden){
    const {ready,total}=preparedCount(nearest);
    shortcut.textContent=nearest.fields.title+" · 준비 "+ready+"/"+total+" · 제출 전 점검";
    shortcut.onclick=()=>{
      state.domain="과제";remember();render();
      el("items").querySelector('[data-item="'+CSS.escape(nearest.id)+'"]')?.focus();
    };
  }
  el("items").replaceChildren();
  if(domain==="과제")orderAssignments(items).forEach(i=>assignmentRow(i,el("items")));
  else items.filter(i=>i.fields.date>=data.today && i.fields.date<=next)
    .sort((a,b)=>a.fields.date.localeCompare(b.fields.date)).forEach(i=>itemRow(i,el("items")));
  if(!el("items").childElementCount)el("items").append(tag("p",domain==="과제"?"확정된 과제가 없습니다.":"예정된 항목이 없습니다."));
  if(state.returnAssignment){
    const row=el("items").querySelector('[data-item="'+CSS.escape(state.returnAssignment)+'"]');
    row?.focus({preventScroll:true});window.scrollTo(0,state.returnScroll);
    delete state.returnAssignment;delete state.returnScroll;remember();
  }
  const proposals=pending.filter(p=>inDomain(p.draft.domain) && (!showAllPending || ((!sourceFilter || p.version===sourceFilter) && (!generationFilter || String(p.generation)===generationFilter))));
  el("proposal-scope").textContent="· "+(showAllPending?(sourceFilter?"선택한 자료":"모든 분야"):domain);
  el("pending").textContent=String(proposals.length);
  el("pending-hint").textContent=proposals.length?"먼저 확인":"";
  const list=el("proposals"), retained=modal.open && modal.parentElement?.closest("#proposals > [data-proposal]");
  const currentReview=retained && data.proposals.find(p=>p.id===retained.dataset.proposal && inDomain(p.draft.domain));
  if(currentReview){
    refreshOpenReview?.(currentReview);
    // Keep the live form and keyboard focus attached while reconciling the surrounding cards.
    for(const child of [...list.childNodes])if(child!==retained)child.remove();
    let before=true;
    for(const p of proposals){
      if(p.id===retained.dataset.proposal){before=false;continue;}
      const fragment=document.createDocumentFragment();review(p,fragment,true);
      list.insertBefore(fragment,before?retained:null);
    }
  }else{
    if(retained){modal.close();document.body.append(modal);}
    list.replaceChildren();
    proposals.forEach(p=>review(p,list));
  }
  const historyRows=data.proposals.filter(p=>["held","rejected","approved"].includes(p.state) && inDomain(p.draft.domain));
  el("past-proposals").replaceChildren();
  el("review-history").hidden=showAllPending || !historyRows.length;
  if(!showAllPending)historyRows.forEach(p=>review(p,el("past-proposals")));
  if(!el("proposals").childElementCount)el("proposals").textContent="검토 대기 제안이 없습니다.";
  el("source").replaceChildren(new Option("자료 선택",""),...data.sources.map(s=>new Option(s.title,s.version)));el("source").value=state.source||"";
  const source=data.sources.find(s=>s.version===state.source);el("permit").disabled=!source;el("permit").textContent=source?.allowed?"자료 허용 취소":"비서에 자료 허용";
  syncChat();
  const chats=data.chat.filter(c=>inDomain(c.domain));
  el("messages").textContent=chats.length?"":"저장된 로컬 대화가 없습니다.";for(const c of chats){const r=section(el("messages"),c.question);r.append(tag("p",c.response));const p=data.proposals.find(p=>p.id===c.proposal);if(p)review(p,r);}
 }else{
  el("show-undated").checked=state.undated!==false;el("undated-section").hidden=state.undated===false;
  el("kind").value=state.kind||"";el("candidates").checked=state.candidates===true;el("candidate-section").hidden=!el("candidates").checked;
  const day=state.day,first=day.slice(0,7)+"-01",end=dateAt(first,1,-1),grid=el("grid");grid.replaceChildren();
  el("month").textContent=day.slice(0,7)+" · 한국 시간";el("selected").textContent=day;
  el("month-title").textContent=Number(day.slice(5,7))+"월";
  el("month-title").setAttribute("aria-label",day.slice(0,4)+"년 "+el("month-title").textContent+" 일정");
  const items=data.items.filter(i=>!state.kind||i.fields.kind===state.kind);
  const props=el("candidates").checked?data.proposals.filter(p=>p.state==="discovered"&&(!state.kind||p.draft.kind===state.kind)):[];
  const offset=(new Date(first+"T00:00Z").getUTCDay()+6)%7;
  for(let i=offset;i>0;i--){
    const previous=tag("span",Number(dateAt(first,0,-i).slice(-2)));
    previous.setAttribute("aria-hidden","true");grid.append(previous);
  }
  const upcoming=items.filter(i=>!i.fields.done && i.fields.date>=data.today)
    .sort((a,b)=>a.fields.date.localeCompare(b.fields.date) || (a.fields.start||"24:00").localeCompare(b.fields.start||"24:00") || a.id.localeCompare(b.id));
  const entries=upcoming.slice(0,3).map(item=>{
    const f=item.fields,li=tag("li");
    li.append(button(f.date+" · "+f.title,()=>selectDate(f.date)));return li;
  });
  el("upcoming").replaceChildren(...(entries.length?entries:[tag("li","다가오는 확정 일정이 없습니다.")]));
  for(let d=first;d<=end;d=dateAt(d,0,1)){const count=items.filter(i=>i.fields.date===d).length;
   const candidates=props.filter(p=>p.draft.date===d).length;
   const b=button(Number(d.slice(-2)),()=>selectDate(d));
   if(count){
     const mark=tag("span",count>1?String(count):"");
     mark.className="confirmed-mark";mark.setAttribute("aria-hidden","true");b.append(mark);
   }
   if(candidates){
     const badge=tag("span"),label=tag("span","제안 ");
     badge.className="cand";label.className="cand-l";badge.append(label,String(candidates));b.append(badge);
   }
   b.setAttribute("aria-label",d+" 확정 "+count+(candidates?" 제안 "+candidates:""));
   b.setAttribute("aria-pressed",String(d===day));grid.append(b);}
  for(const id of ["items","undated","proposals"])el(id).replaceChildren();
  for(const i of items){if(!i.fields.date)itemRow(i,el("undated"));else if(i.fields.date===day)itemRow(i,el("items"));}
  props.filter(p=>p.draft.date===day || (!p.draft.date && state.undated!==false)).forEach(p=>review(p,el("proposals")));
 }
 if(focusGroup && focusReview && !modal.open)el(focusGroup).querySelector('[data-review="'+CSS.escape(focusReview)+'"]')?.focus({preventScroll:true});
}
function edit(proposal,item,invoker=document.activeElement,reopen=false){
 const inline=brief && proposal?.needs_confirmed_date && invoker.closest("#proposals > [data-proposal]");
 if(modal.open && modal.getAttribute("aria-busy")==="true")return;
 if(modal.open && inline && modal.parentElement===inline && !reopen){
   invoker.setAttribute("aria-expanded","false");modal.close();return;
 }
 if(modal.open){
   modal.parentElement?.querySelector('[aria-controls="editor"]')?.setAttribute("aria-expanded","false");
   modal.close();
 }
 if(inline){inline.append(modal);invoker.setAttribute("aria-expanded","true");modal.setAttribute("role","region");}
 else{document.body.append(modal);modal.removeAttribute("role");}
 const f=item?.fields||proposal?.draft||{domain:"개인",kind:"task",date:state.day,checks:[]};
 const form=tag("form"),key=crypto.randomUUID();
 const dismiss=()=>{if(form.parentElement===modal){if(inline)modal.close();else dismissDialog(modal);}};
 const reviewGroup=invoker.closest("#proposals,#messages,#past-proposals")?.id;
 refreshOpenReview=null;
 modal.onclose=()=>{
   if(modal.open)return;
   refreshOpenReview=null;
   if(inline){
     invoker.setAttribute("aria-expanded","false");document.body.append(modal);modal.removeAttribute("role");render();
   }
   if(invoker?.isConnected)invoker.focus({preventScroll:true});
   else{
     const card=reviewGroup && proposal && el(reviewGroup).querySelector('[data-review="'+CSS.escape(proposal.id)+'"]');
     const fallback=brief?(el("domain").checkVisibility()?el("domain"):el("domain-tabs").querySelector("[aria-pressed=true]")):el("manual");
     (card||fallback)?.focus({preventScroll:true});
   }
 };
 modal.replaceChildren(tag("h2",proposal?"제안 검토":item?"항목 편집":"직접 추가"),form);
 modal.firstChild.id="editor-title";
 if(proposal)modal.firstChild.textContent="Lens 제안 검토 · "+proposal.draft.title;
 function field(label,node){const l=tag("label",label+" ");l.append(node);form.append(l);return node;}
 function input(type,value){const n=tag("input");n.type=type;n.value=value||"";return n;}
 const missingReference=inline && !proposal.references?.some(Boolean);
 if(proposal){form.append(tag("p","승인 대기 · 아직 일정에 없음"),tag("p",proposal.facts.reason),missingReference?document.createDocumentFragment():evidence(proposal,true),tag("p","원문 날짜 · "+((proposal.facts.dates||[]).map(d=>d.raw+(d.date?"":" · 연도 없음")).join(", ")||"미기재")));}
 const title=field("제목",input("text",f.title));title.required=true;title.maxLength=200;
 const domain=field("분야",option(Object.fromEntries(domains.map(d=>[d,d])),f.domain)),kind=field("유형",option(kinds,f.kind));
 const day=field("확정 날짜",input("date",f.date));
 day.required=!!proposal?.needs_confirmed_date;
 const yearInputs=[];
 function clearOtherYears(keep){for(const input of yearInputs)if(input!==keep)input.value="";}
 day.oninput=()=>clearOtherYears();
 function setDay(value,sourceYear){
   clearOtherYears(sourceYear);
   day.value=value;
   form.dispatchEvent(new Event("input",{bubbles:true}));
 }
 for(const d of proposal?.facts.dates||[]){
  if(d.date)form.append(button(d.raw+" 넣기",()=>setDay(d.date)));
  else if(d.month&&d.day){const year=field(d.raw+" 확정 연도",input("number"));year.min="1000";year.max="9999";yearInputs.push(year);
   function applyYear(){
     const valid=year.validity.valid && /^\d{4}$/.test(year.value);
     const value=valid?[year.value,String(d.month).padStart(2,"0"),String(d.day).padStart(2,"0")].join("-"):"";
     setDay(value,year);
   }
   year.oninput=applyYear;
   if(inline){
     const label=year.parentElement;
     label.className="year-label";
     label.firstChild.textContent="연도 ";
     year.setAttribute("aria-label",d.raw+" 확정 연도");label.append(tag("span","년 "+d.raw));
   }
   form.append(button(d.raw+" 넣기",()=>{applyYear();if(!day.value)year.focus();}));}
 }
 form.append(button("날짜 비우기",()=>setDay("")));
 const start=field("시작",input("time",f.start)),end=field("종료",input("time",f.end));
 const done=field("항목 완료",input("checkbox"));done.checked=!!f.done;
 const checks=tag("div");form.append(checks);
 function check(c){const row=tag("div"),mark=input("checkbox"),name=input("text",c.text);mark.checked=!!c.done;
  mark.setAttribute("aria-label","체크 완료");name.setAttribute("aria-label","체크 항목");row.append(mark,name,button("체크 삭제",()=>row.remove()));checks.append(row);}
 const addCheck=button("체크 추가",()=>check({}));
 f.checks.forEach(check);form.append(addCheck);
 if(proposal){
   const options=tag("details");
   options.append(tag("summary","제안 내용 편집"));
   for(const control of [title,domain,kind,start,end,done])options.append(control.parentElement);
   options.append(checks,addCheck);
   if(inline){
     const years=new Set(yearInputs.map(input=>input.parentElement));
     for(const node of [...form.children])if(!years.has(node))options.append(node);
     if(missingReference)form.append(evidence(proposal,true));
     form.append(options);
   }else form.append(tag("p",[f.start,f.end].filter(Boolean).join("–")||"시간 지정 없음"),options);
 }
 datePicker(day);timePicker(start);timePicker(end);
 const error=tag("p");error.setAttribute("role","alert");const submit=tag("button",proposal?"승인하여 등록":"저장");submit.type="submit";
 if(proposal && !inline)form.append(tag("p",day.required?"원문에 연도가 없습니다. 유효한 확정 날짜를 입력해야 승인할 수 있습니다.":"날짜를 비워 승인하면 날짜 미정 항목으로 등록됩니다."));
 const close=button(inline?"취소":"닫기",dismiss);
 const progress=tag("p");progress.setAttribute("role","status");modal.insertBefore(progress,form);
 let busy=false,readOnly=false,reopenOnVerify=false,token=null;
 const verify=button("승인 결과 다시 확인",()=>verifyApproval(reopenOnVerify));
 const calendar=tag("a","확정 일정 보기");calendar.hidden=true;
 verify.hidden=true;form.append(error,submit,close,verify,calendar);
 if(inline){
   modal.firstChild.classList.add("vh");
   const line=tag("div");line.className="year-line";
   for(const year of yearInputs)line.append(year.parentElement);
   line.append(submit,close);form.prepend(line);
   refreshOpenReview=current=>{
     if(busy || readOnly || current.state==="discovered" && current.revision===proposal.revision)return;
     readOnly=true;reopenOnVerify=current.state==="discovered";verify.hidden=current.state!=="approved" && !reopenOnVerify;
     verify.textContent=reopenOnVerify?"최신 제안 열기":"확정 항목 확인";
     inline.querySelector("strong").textContent=current.draft.title+" · "+states[current.state];
     error.textContent="제안 상태가 변경되었습니다. 현재 상태 · "+states[current.state]+" · 입력값을 유지했습니다.";
     updateControls();
   };
 }
 function updateControls(){
   for(const control of form.elements)control.disabled=busy || (readOnly && control!==close && control!==verify);
   submit.disabled=busy || readOnly || (day.required && !day.validity.valid);
   submit.textContent=busy?(proposal?"승인 처리 중…":"저장 중…"):(token?"겹쳐도 추가":proposal?"승인하여 등록":"저장");
   modal.setAttribute("aria-busy",String(busy));
 }
 function working(text){
   busy=!!text;progress.textContent=text;updateControls();
 }
 function showSaved({item:saved,confirmedByRequest}){
   calendar.href="/static/calendar.html"+(saved.fields.date?"?day="+saved.fields.date:"");
   if(!confirmedByRequest){
     readOnly=true;verify.hidden=true;calendar.hidden=false;
     error.textContent="다른 요청에서 이미 승인했습니다. 확정 항목 · "+saved.fields.title+" · "+(saved.fields.date||"날짜 미정");
     return;
   }
   status("승인이 반영되었습니다. 현재 일정 · "+saved.fields.title+" · "+(saved.fields.date||"날짜 미정"));
   dismiss();
 }
 async function verifyApproval(reopen=false){
   working("서버의 확정 항목을 다시 확인하는 중입니다.");
   try{
     await reload();
     const receipt=await api(root+"/proposals/"+proposal.id+"/actions/"+key);
     const saved=approvalResult(data.items,proposal.id,receipt.item);
     if(receipt.item && !saved)throw Error("확정 일정을 다시 조회해 주세요.");
     const current=data.proposals.find(row=>row.id===proposal.id);
     if(saved){showSaved(saved);return;}
     if(current?.state==="discovered" && current.revision===proposal.revision && !reopen){
       readOnly=false;verify.hidden=true;
       error.textContent="아직 승인되지 않았습니다. 같은 요청으로 다시 시도해 주세요.";
     }else if(current?.state==="discovered" && reopen){
       working("");edit(current,null,invoker,true);return;
     }else{
       readOnly=true;reopenOnVerify=true;verify.hidden=current?.state!=="discovered";verify.textContent="최신 제안 열기";
       error.textContent="제안 상태가 변경되었습니다. "+(current?.state==="discovered"?"최신 제안을 확인해 주세요.":"현재 상태 · "+(states[current?.state]||"조회 불가"));
     }
   }catch{
     readOnly=true;verify.hidden=false;verify.textContent="승인 결과 다시 확인";
     error.textContent="승인 결과를 확인하지 못했습니다. 다시 확인해 주세요.";
   }finally{if(form.parentElement===modal)working("");}
 }
 if(proposal){
   for(const [label,action] of [["보류","hold"],["거절","reject"]]){
     const controls=inline?form.querySelector("details"):form;
     controls.append(button(label,async()=>{
       if(busy || readOnly)return;
       working(label+" 처리 중입니다.");
       try{await change("/proposals/"+proposal.id+"/"+action,{revision:proposal.revision});dismiss();status(label+"했습니다.");}
       catch(err){error.textContent=err.message;}
       finally{working("");}
     }));
   }
 }
 if(item?.proposal)form.append(button("일정에서 제거",async()=>{if(await removeApproved(item))dismiss();}));
 if(item&&!item.proposal)form.append(button("직접 항목 삭제",async()=>{if(await confirmAction("이 직접 항목을 삭제하시겠습니까?","일정 삭제")){await change("/items/"+item.id+"/remove",{revision:item.revision});dismiss();}}));
 updateControls();
 form.oninput=()=>{if(busy||readOnly)return;token=null;updateControls();};
 form.onsubmit=async e=>{
   e.preventDefault();
   if(submit.disabled || modal.dataset.closing!==undefined)return;
   const submittedFields={title:title.value,domain:domain.value,kind:kind.value,date:day.value,start:start.value,end:end.value,done:done.checked,
     checks:[...checks.children].map(row=>({text:row.children[1].value,done:row.children[0].checked}))};
   working(proposal?"승인 요청을 처리하는 중입니다.":"저장하는 중입니다.");
   error.textContent="";
   const path=proposal?"/proposals/"+proposal.id+"/approve":item?"/items/"+item.id+"/edit":"/items";
   try{
     const result=await change(path,{key,revision:proposal?.revision||item?.revision,fields:submittedFields,overlap_confirmation:token});
     if(proposal){
       const saved=approvalResult(data.items,proposal.id,result.item);
       if(saved)showSaved(saved);else await verifyApproval();
     }else{dismiss();status("저장했습니다.");}
   }catch(err){
     if(proposal && (!err.status || err.status>=500)){
       await verifyApproval();return;
     }
     token=err.data?.confirmation||null;
     error.textContent=[err.message,...(err.data?.overlaps||[]).map(h=>h.title)].join(" · ");
     if(proposal && err.status===409 && !token){
       readOnly=true;reopenOnVerify=err.data?.reason!=="already_approved";verify.hidden=false;
       verify.textContent=err.data?.reason==="already_approved"?"확정 항목 확인":"최신 제안 열기";
       error.textContent+=" 입력값을 유지했습니다. 현재 서버 상태를 확인해 주세요.";
     }
   }finally{if(form.parentElement===modal)working("");}
 };
 if(inline){
   modal.onkeydown=event=>{
     if(event.key==="Escape" && !busy && !modal.querySelector("select:open, :popover-open")){event.preventDefault();dismiss();}
   };
   modal.show();
   (yearInputs[0]||day).focus({preventScroll:true});
 }else{modal.onkeydown=null;modal.showModal();}
}
if(brief){


 function selectDomain(domain){
   state.domain=domain;el("domain").value=domain;remember();
   if(data)render();else syncChat();
 }
 for(const name of ["전체",...domains]){
   const tab=button(name,()=>selectDomain(name));tab.dataset.domain=name;
   tab.setAttribute("aria-pressed",String(name===(state.domain||"전체")));el("domain-tabs").append(tab);
 }
 el("return-overview").onclick=()=>selectDomain("전체");
 el("pending-link").onclick=()=>{selectDomain("전체");el("lens-tools").open=true;};
 el("next-deadline").onclick=()=>selectDomain("전체");
 el("domain").onchange=e=>selectDomain(e.target.value);
 el("planner-retry").onclick=()=>reload().catch(reportReadFailure);
 el("source").onchange=e=>{state.source=e.target.value;remember();render();};
 el("permit").onclick=()=>change("/sources/"+state.source,{allowed:!data.sources.find(s=>s.version===state.source).allowed}).catch(e=>status(e.message));
 const question=el("question");
 question.value=state.question||"";
 question.oninput=()=>{state.question=question.value;remember();};
 el("chat").onsubmit=async e=>{
   e.preventDefault();
   const domain=state.domain||"전체",text=question.value;
   const source=data?.sources.find(s=>s.version===state.source);
   if(!plannerReady || sendingQuestion || !text.trim() || !localQuestionAllowed(domain,source))return;
   sendingQuestion=true;syncChat();
   try{
     await change("/chat",{question:text,domain,version:source?.version||null});
     if(question.value===text){question.value="";state.question="";remember();}
     el("local-tools").open=true;
     status("로컬 답변이 저장되었습니다.");
   }catch(err){status(err.message);}
   finally{sendingQuestion=false;syncChat();}
 };
 for(const q of ["우선 할 일은 무엇인가요?","제안의 근거를 확인해 주세요.","내용 이해를 확인해 주세요."])el("starters").append(button(q,()=>{el("question").value=q;state.question=q;remember();el("question").focus();}));
}else{
 el("prev").onclick=()=>selectDate(dateAt(state.day.slice(0,7)+"-01",-1));el("next").onclick=()=>selectDate(dateAt(state.day.slice(0,7)+"-01",1));el("today").onclick=()=>selectDate(data.today);
 el("kind").onchange=e=>{state.kind=e.target.value;remember();render();};el("candidates").onchange=e=>{state.candidates=e.target.checked;remember();render();};
 el("show-undated").onchange=e=>{state.undated=e.target.checked;remember();render();};
 el("manual").onclick=()=>edit();
}
window.addEventListener("pageshow",()=>reload().catch(reportReadFailure));
window.addEventListener("focus",()=>{if(data&&!modal.matches(":modal"))reload(true).catch(reportReadFailure);});
