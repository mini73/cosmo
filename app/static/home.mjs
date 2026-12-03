import {api} from "./local-api.mjs";

const el=id=>document.getElementById(id);
const kinds={event:"일정",task:"할 일",deadline:"마감"};
const failed="불러오기 실패";
let request=0, locked=false;
function line(text){
  const li=document.createElement("li");li.textContent=text;return li;
}
function list(id,rows,empty){
  el(id).replaceChildren(...(rows.length?rows:[empty]).map(line));
}
function references(node,item){
  for(const ref of item.references){
    const a=document.createElement("a");
    a.href="/static/evidence.html?"+new URLSearchParams({version:ref.version,generation:ref.generation})+"#block-"+ref.block;
    a.textContent=[ref.title,ref.page!=null?ref.page+"쪽":"","블록 "+ref.block].filter(Boolean).join(" · ");
    node.append(" ",a);
  }
  if(item.from_proposal && !item.references.length)node.append(" 정확한 원문 위치 확인 필요");
}
function render({day,cards,errors}){
  const date=new Date(day+"T00:00:00Z");
  el("orbit-date").textContent=date.toLocaleDateString("ko-KR",{month:"long",day:"numeric",weekday:"long",timeZone:"UTC"});
  const next=cards.deadline?.[0], days=next?(Date.parse(next.date+"T00:00:00Z")-date)/86400000:0;
  el("deadline").textContent=next?.title??(cards.deadline?"예정된 마감이 없습니다.":failed);
  if(next?.id)el("deadline").dataset.item=next.id;
  else delete el("deadline").dataset.item;
  el("deadline-in").textContent=next?(days?"D−"+days:"오늘 마감"):"";
  el("deadline-time").textContent=next?[next.date,next.start||"시간 지정 없음"].join(" · "):"";
  el("deadline-calendar").href="/static/calendar.html"+(next?"?day="+next.date:"");
  el("deadline-source").replaceChildren();if(next)references(el("deadline-source"),next);

  const pending=cards.pending;
  el("pending").textContent=pending?pending.total+"건":"";
  el("pending-domains").textContent=pending?Object.entries(pending.domains).map(([k,v])=>k+" "+v+"건").join(" · "):"";
  list("pending-title",pending?.titles??[],pending?"검토할 제안이 없습니다.":failed);
  const today=(cards.today??[]).map(i=>{
    const li=line([kinds[i.kind],i.start?(i.kind==="event"?i.start+"–"+i.end:i.start):"시간 지정 없음",i.title].join(" · "));
    if(i.id)li.dataset.item=i.id;return li;
  });
  el("today").replaceChildren(...(today.length?today:[line(cards.today?"오늘 예정된 항목이 없습니다.":failed)]));
  el("undated").textContent=cards.undated?cards.undated.length+"건":"";
  const undated=(cards.undated??[]).map(i=>{const li=line(i.title);if(i.id)li.dataset.item=i.id;references(li,i);return li;});
  el("undated-list").replaceChildren(...(undated.length?undated:[line(cards.undated?"날짜 미정 할 일이 없습니다.":failed)]));

  const count=cards.collection,space=cards.space;
  list("report",["자료 수 · "+(count?count.total+"건":failed),
    "관계 수 · "+(cards.relations===undefined?failed:cards.relations===null?"집계 준비 중":cards.relations+"건"),
    "이번 주 새 자료 · "+(count?count.added+"건":failed),
    "가장 많은 분류 · "+(space?(space.top.join(", ")||"분류된 자료 없음"):failed)],"");
  const byDay=count?.by_day;
  const week=el("week-days");
  week.hidden=!byDay;
  week.replaceChildren(...(byDay??[]).map((amount,i)=>{
    const weekday="월화수목금토일"[i],cell=line(weekday),bar=document.createElement("span");
    const label=weekday+"요일 "+amount+"건";
    bar.style.height=Math.max(2,Math.round(38*amount/Math.max(1,...byDay)))+"px";
    cell.prepend(bar);cell.setAttribute("aria-label",label);cell.title=label;return cell;
  }));
  list("space-groups",Object.entries(space?.groups??{}).map(([name,n])=>name+" · "+n+"건"),space?"보관 중인 자료가 없습니다.":failed);
  const affected={"h-dl":["deadline"],"h-prop":["pending"],"h-today":["today"],
    "h-todo":["undated"],"h-rep":["collection","relations","space"],"h-space":["space"]};
  for(const [heading,keys] of Object.entries(affected)){
    const actions=el(heading).closest("section").querySelector(".actions");
    const previous=actions.querySelector("button");
    if(keys.some(key=>errors.includes(key))){
      if(!previous){
        const retry=document.createElement("button");
        retry.textContent="다시 시도";retry.setAttribute("aria-label",el(heading).textContent+" 다시 시도");
        retry.onclick=refresh;actions.append(retry);
      }
    }else previous?.remove();
  }
  el("retry-home").hidden=true;
  el("status").textContent=errors.length?"일부 정보를 불러오지 못했습니다.":"";
  el("overview").hidden=false;
}
function clear(){
  ++request;
  delete el("deadline").dataset.item;
  el("overview").hidden=true;el("retry-home").hidden=true;
  for(const id of ["orbit-date","deadline","deadline-in","deadline-time","deadline-source","pending","pending-domains",
                   "pending-title","today","undated","undated-list","report","week-days","space-groups"])el(id).replaceChildren();
  el("deadline-calendar").href="/static/calendar.html";
  el("status").textContent="불러오는 중";
}
async function refresh(){
  if(locked||document.hidden)return;
  const id=++request;
  el("status").textContent="불러오는 중";
  try{
    const data=await api("/api/v1/home/overview");
    if(id===request)render(data);
  }catch(error){
    if(id!==request)return;
    clear();el("status").textContent=error.message;el("retry-home").hidden=false;
  }
}
window.addEventListener("cosmo-locked",()=>{locked=true;clear();});
window.addEventListener("pagehide",clear);
window.addEventListener("pageshow",refresh);
window.addEventListener("focus",refresh);
window.addEventListener("cosmo-data-changed",refresh);
document.addEventListener("visibilitychange",()=>document.hidden?clear():refresh());
el("retry-home").onclick=refresh;
