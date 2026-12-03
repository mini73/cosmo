import {datePicker,formatSuggestions} from "./pickers.mjs";
import {searchSequence} from "./search-order.mjs";
import {resultMeta,evidenceHref} from "./result-meta.mjs";
import {api} from "./local-api.mjs";
import {refreshAnalysisState} from "./analysis-state.mjs";
import {showReviewContext} from "./review-context.mjs";
const el=id=>document.getElementById(id);
const form=el("find");
formatSuggestions(form.elements.format);
form.querySelectorAll('input[type="date"]').forEach(datePicker);
const requests=searchSequence(params=>api("/api/v1/search?"+params));
const layout=document.querySelector(".search-layout");
let selected,selectedButton,readingY=0,timer,returnToRow=false;
const remembered=history.state || {};
for(const [name,value] of Object.entries(remembered.filters || {})){
  const control=form.elements.namedItem(name);
  if(control?.type==="checkbox") control.checked=value==="1";
  else if(control) control.value=value;
}
el("period").value=remembered.period || "";
form.querySelector("details").open=Boolean(remembered.filtersOpen);
el("related").open=Boolean(remembered.relatedOpen);
history.scrollRestoration="manual";
function resultKey(group,row){
  return JSON.stringify([group,row.origin,row.source,row.generation,row.block]);
}
function state(){
  history.replaceState({
    filters:Object.fromEntries(new FormData(form)),period:el("period").value,
    filtersOpen:form.querySelector("details").open,relatedOpen:el("related").open,
    result:selected?.source?selectedButton?.dataset.key:null,y:readingY,returnToRow
  }, "");
}
function position(row){
  const page=row.anchor?.page;
  return [row.format?.toUpperCase(), page!=null?page+"쪽":"",row.block>0?"블록 "+row.block:""].filter(Boolean).join(" · ");
}
function select(row,button){
  selectedButton?.setAttribute("aria-pressed","false");
  selectedButton=button;
  button.setAttribute("aria-pressed","true");
  readingY=scrollY;
  selected=row;el("preview").hidden=false;
  el("title").textContent=row.title;el("excerpt").textContent=row.snippet;
  const similar=button.closest("#similar")!==null;
  el("match-kind").textContent=[similar?"유사성 추정":"단어 일치",position(row)].filter(Boolean).join(" · ");
  const range=el("period").selectedOptions[0];
  el("preview-query").textContent=[el("q").value,range.value?range.textContent:[form.elements.start.value,form.elements.end.value].filter(Boolean).join(" ~ ")||"모든 기간"].filter(Boolean).join(" · ");
  const panel=el("preview-proposals");
  panel.dataset.key="";panel.replaceChildren();
  if(row.origin==="file" && row.generation)showReviewContext(panel,row.source,row.generation).catch(()=>{
    if(panel.dataset.key===row.source+"/"+row.generation)panel.textContent="제안 상태 확인 불가";
  });
  el("result-meta").textContent=resultMeta(row);
  const map=el("open-map");map.hidden=!row.document;
  if(row.document)map.href="/static/space.html?"+new URLSearchParams({document:row.document,version:row.source,generation:row.generation||0});
  else map.removeAttribute("href");
  const open=el("open");
  const href=evidenceHref(row);
  if(href)open.href=href;else open.removeAttribute("href");
  el("add-source").disabled=row.origin!=="file" || !row.generation;
  state();
}
function list(target,rows){
  const root=el(target);root.replaceChildren();
  for(const row of rows){
    const li=document.createElement("li"),button=document.createElement("button"),excerpt=document.createElement("p");
    button.type="button";button.textContent=row.title;button.dataset.key=resultKey(target,row);
    button.setAttribute("aria-pressed","false");
    button.onclick=event=>{
      if(layout.dataset.state!=="ready")return;
      if(event.isTrusted)returnToRow=true;
      select(row,button);
      if(event.isTrusted && matchMedia("(max-width:48rem)").matches){
        form.closest("main").classList.add("mobile-reading");
        el("return-list").focus();
      }
    };
    const meta=document.createElement("small");
    meta.textContent=[position(row),resultMeta(row)].filter(Boolean).join(" · ");
    meta.title=meta.textContent;
    excerpt.textContent=row.snippet;li.append(button,meta,excerpt);root.append(li);
  }
}
function highlight(terms){
  if(!CSS.highlights) return;
  const ranges=[];
  for(const paragraph of document.querySelectorAll("#exact li p")){
    const walker=document.createTreeWalker(paragraph,NodeFilter.SHOW_TEXT);
    for(let node=walker.nextNode();node;node=walker.nextNode()){
      const text=node.data.toLowerCase();
      for(const term of terms){
        for(let pos=text.indexOf(term);pos>=0;pos=text.indexOf(term,pos+term.length)){
          const range=new Range();range.setStart(node,pos);range.setEnd(node,pos+term.length);ranges.push(range);
        }
      }
    }
  }
  CSS.highlights.set("query",new Highlight(...ranges));
}
function markPending(){
  clearTimeout(timer);
  requests.invalidate();
  layout.dataset.state="pending";
  const rows=layout.querySelectorAll(".results button");
  for(const button of rows)button.disabled=true;
  selected=undefined;
  el("add-source").disabled=true;
  el("preview-proposals").dataset.key="";
  el("preview").hidden=true;
  form.closest("main").classList.remove("mobile-reading");
  el("retry-search").hidden=true;
  el("message").textContent=rows.length?"검색하는 중 · 아래는 이전 결과입니다.":"검색하는 중";
  el("exact-count").textContent="조회 중";el("similar-count").textContent="유사 후보 조회 중";el("similar-total").textContent="조회 중";
}
function restoreRow(button,y){
  if(!button)return;
  const doc=document.documentElement;
  function focus(){
    if(!button.isConnected || button.disabled || selectedButton!==button)return;
    form.closest("main").classList.remove("mobile-reading");
    button.focus({preventScroll:true});
    scrollTo(0,y);
  }
  if(doc.hasAttribute("data-session-covered")){
    const observer=new MutationObserver(()=>{
      if(!doc.hasAttribute("data-session-covered")){observer.disconnect();focus();}
    });
    observer.observe(doc,{attributes:true,attributeFilter:["data-session-covered"]});
  }else focus();
}
async function run(restore=false){
  if(el("q").value.includes("지난 학기") && !form.elements.start.value && !form.elements.end.value){
    el("period").value="term";period("term");
  }
  const params=new URLSearchParams(new FormData(form));
  const previous=restore?remembered.result:selectedButton?.dataset.key;
  markPending();
  try{
    const data=await requests.load(params);
    if(!data)return;
    layout.dataset.state="ready";
    const hasTerms=data.terms.length>0;
    el("message").textContent=[hasTerms?(data.results.length?"단어 검색 "+data.results.length+"건":"일치하는 자료가 없습니다."):"검색어를 입력해 주세요.",
      params.get("start")||params.get("end")?[params.get("start"),params.get("end")].join(" ~ "):"",data.semantic_limit].filter(Boolean).join(" · ");
    el("exact-count").textContent=hasTerms?data.results.length+"건":"—";
    const similarCount=!hasTerms?"—":data.semantic_limit?(data.similar.length?data.similar.length+"건 · 일부 확인":"확인 불가"):data.similar.length+"건";
    el("similar-total").textContent=similarCount;
    el("similar-count").textContent=["유사성으로 추정한 후보 "+similarCount,data.semantic_limit].filter(Boolean).join(" · ");
    const activeFilters=[...params].some(([name,value])=>!["q","date_kind"].includes(name)&&value);
    el("clear-filters").hidden=!activeFilters;
    list("exact",data.results);list("similar",data.similar);highlight(data.terms);
    selected=undefined;selectedButton=undefined;el("preview").hidden=true;
    const match=[...document.querySelectorAll("#exact button,#similar button")].find(b=>b.dataset.key===previous);
    if(match)match.click();
    else {
      form.closest("main").classList.remove("mobile-reading");
      if(!matchMedia("(max-width:48rem)").matches)el("exact").querySelector("button")?.click();
    }
    if(restore && match && remembered.returnToRow){
      readingY=remembered.y||0;
      returnToRow=true;
      restoreRow(match,readingY);
    }
    state();
    return true;
  }catch(error){
    layout.dataset.state="error";
    const retained=layout.querySelector(".results button");
    el("message").textContent="검색 실패 · "+error.message+(retained?" · 아래는 이전 결과입니다.":"");
    el("exact-count").textContent="확인 불가";el("similar-count").textContent="유사 후보 확인 불가";el("similar-total").textContent="확인 불가";
    el("retry-search").hidden=false;
  }
}

function period(value){
  const now=new Date(),start=new Date(now),end=new Date(now);
  if(value==="term"){
    const y=now.getFullYear(),m=now.getMonth();
    if(m>=2 && m<8){start.setFullYear(y-1,8,1);end.setFullYear(y,2,0);}
    else{const year=m<2?y-1:y;start.setFullYear(year,2,1);end.setFullYear(year,8,0);}
  }else if(value) start.setDate(now.getDate()-Number(value)+1);
  const iso=d=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-");
  form.elements.start.value=value?iso(start):"";form.elements.end.value=value?iso(end):"";
}
el("period").onchange=e=>{clearTimeout(timer);period(e.target.value);run();};
form.oninput=event=>{
  returnToRow=false;
  if(event.target.name==="start" || event.target.name==="end")el("period").value="";
  markPending();state();timer=setTimeout(()=>run(),200);
};
form.onsubmit=e=>{e.preventDefault();clearTimeout(timer);run();};
form.onreset=()=>{returnToRow=false;markPending();timer=setTimeout(()=>run(),0);};
el("sample").onclick=()=>{el("q").value="WPA2";run();};
el("return-list").onclick=()=>restoreRow(selectedButton,readingY);
el("open-map").onclick=el("open").onclick=()=>{
  returnToRow=true;
  const rect=selectedButton?.getBoundingClientRect();
  if(!matchMedia("(max-width:48rem)").matches && rect && rect.bottom>0 && rect.top<innerHeight)readingY=scrollY;
  state();
};
el("add-source").onclick=()=>{
  if(!selected || selected.origin!=="file" || !selected.generation)return;
  el("send-image").checked=false;
  const list=el("sources"),value=selected.source+"/"+selected.generation;
  if(!Array.from(list.options).some(o=>o.value===value)) list.add(new Option(selected.title+" · "+selected.generation+"세대",value,true,true));
};
el("clear-sources").onclick=()=>{
  el("sources").replaceChildren();
  el("send-image").checked=false;
};
el("sources").onchange=()=>{el("send-image").checked=false;};
for(const id of ["wrong","correct","undo"])el(id).onclick=async()=>{
  if(!selected || layout.dataset.state!=="ready")return;
  const row=selected,query=el("q").value;
  try{await api("/api/v1/search/feedback",{query,source:row.source,judgement:id});
    if(selected!==row || query!==el("q").value || !await run())return;
    el("message").textContent=id==="undo"?"검색 보정을 해제했습니다.":"검색 보정을 기록했습니다.";}
  catch(error){if(selected===row && el("q").value===query)el("message").textContent=error.message;}
};
let reviewSequence=0, pendingDispatch=null;
function clearReview(){
  reviewSequence++;
  pendingDispatch=null;
  el("dispatch-review").hidden=true;
  el("dispatch-content").textContent="";
}
el("analysis").addEventListener("input",clearReview);
el("dispatch-review").onkeydown=event=>{
  if(event.key==="Escape"){
    event.preventDefault();
    el("cancel-review").click();
  }
};
for(const id of ["clear-sources","add-source"])el(id).addEventListener("click",clearReview);
window.addEventListener("pagehide",clearReview);
document.addEventListener("visibilitychange",()=>{if(document.hidden)clearReview();});
el("check-run").onclick=async()=>{
  try{
    const data=await api("/api/v1/assistant/runs/"+el("check-run").dataset.run);
    const label={queued:"대기",running:"분석 중",published:"분류 완료",rejected:"중단",interrupted:"중단",cancelled:"취소"};
    el("ai-status").textContent=(label[data.status]||data.status)+" · 송신 "+data.dispatches+"회";
    refreshOpenHistory();
  }catch(error){el("ai-status").textContent=error.message;}
};
el("dispatch-review").onsubmit=async event=>{
  event.preventDefault();
  const approved=pendingDispatch;
  if(!approved)return;
  clearReview();
  try{
    const result=await api("/api/v1/assistant/"+approved.purpose,approved);
    el("ai-status").textContent=result.message || (result.cached?"저장된 답변을 열었습니다.":"분석을 완료했습니다.");
    if(result.run){el("check-run").hidden=false;el("check-run").dataset.run=result.run;}
    refreshAnalysisState();refreshOpenHistory();
  }catch(error){el("ai-status").textContent=error.message;}
};
for(const id of ["ask","summary","classify","schedule","background-classify","pause","resume","disconnect"])el(id).onclick=async()=>{
  clearReview();
  const seq=reviewSequence;
  try{
    if(["pause","resume","disconnect"].includes(id)){
      el("send-image").checked=false;
      el("ai-status").textContent=(await api("/api/v1/assistant/"+id,{})).message;
      refreshAnalysisState();
      return;
    }
    const sources=Array.from(el("sources").selectedOptions,o=>{
      const [version,generation]=o.value.split("/");return {version,generation:Number(generation)};
    });
    const image=el("send-image");
    if(el("range").value.trim()){
      if(sources.length!==1)throw new Error("부분 요약은 자료 하나를 선택해 주세요.");
      sources[0].blocks=el("range").value.split(",").map(n=>Number(n.trim()));
    }
    if(image.checked){
      image.checked=false;
      if(sources.length!==1 || sources[0].blocks)throw new Error("이미지 원본 전송은 자료 한 개를 선택하고 블록 범위를 비워 주세요.");
      sources[0].image=true;
    }
    if(!sources.length)throw new Error("미리보기 자료 추가로 전송할 자료를 선택해 주세요.");
    const background=id==="background-classify";
    if(background && !sources[0].blocks)throw new Error("배경 분류에 허용할 블록 번호를 입력해 주세요.");
    const purpose=id==="schedule"?"ask":background?"classify":id;
    const body={purpose,sources,question:el("question").value,background,schedule:id==="schedule"};
    const data=await api("/api/v1/assistant/preview",body);
    if(seq!==reviewSequence)return;
    if(data.local){el("ai-status").textContent=data.message;return;}
    pendingDispatch={...body,review:data.review,max_calls:data.max_calls};
    el("dispatch-budget").textContent="OpenAI · "+(data.requests[0].model || "모델 연결 미확인")+" · "+
      (background?"배경":"전경")+" · 최대 "+data.max_calls+"회"+
      (data.combines?" (통합 "+data.combines+"회 포함 · 통합에는 확인한 원문에서 뽑은 인용만 사용)":"");
    el("dispatch-content").textContent=data.requests.map(request=>[request.instructions,
      ...request.input[0].content.map(part=>part.text?JSON.stringify(JSON.parse(part.text),null,2):part.image_url)].join("\n")).join("\n\n");
    el("dispatch-review").hidden=false;
    el("cancel-review").onclick=()=>{clearReview();el(id).focus();};
    el("dispatch-review").querySelector("summary").focus();
    el("ai-status").textContent="송신 전입니다. 본문과 호출 상한을 확인해 주세요.";
  }catch(error){el("ai-status").textContent=error.message;}
};
if(location.hash==="#analysis")el("analysis").open=true;
run(true);
let historyRead = 0;
async function loadHistory(){
  const request=++historyRead;
  const root=el("answers");
  root.textContent="답변 이력을 불러오는 중입니다.";
  try{
    const data=await api("/api/v1/assistant/history");
    if(request!==historyRead)return;
    root.replaceChildren();
    if(!data.records.length)root.textContent="저장된 답변이 없습니다.";
    for(const record of data.records){
      const li=document.createElement("li");
      li.textContent=new Date(record.created).toLocaleString("ko-KR")+" · "+(record.deleted?"삭제된 자료 · 인용 가림":record.question||"근거 권한 철회");
      if(record.answer){
        for(const part of record.answer.parts){
          const p=document.createElement("p");p.textContent=part.text;li.append(p);
          if(record.answer.prompt_revision==="schedule-1"){
            if(part.schedule_review_required)li.append(document.createTextNode("일정과 원문 근거를 더 확인해야 합니다."));
            else for(const [index,fact] of (part.verified_schedules || []).entries()){
              const action=document.createElement("button");action.type="button";
              action.textContent=fact.title+" · Lens에서 검토";
              action.onclick=async()=>{
                action.disabled=true;
                try{
                  const target=await api("/api/v1/assistant/history/"+record.id+"/lens",{part:record.answer.parts.indexOf(part),candidate:index});
                  const params=new URLSearchParams({proposal:target.proposal,source:target.source,generation:target.generation});
                  if(target.state==="discovered")params.set("view","pending");
                  location.assign("/static/brief.html?"+params);
                }catch(error){action.disabled=false;p.textContent=part.text+"\n"+error.message;}
              };
              li.append(action);
            }
          }
          for(const c of part.citations){
            const a=document.createElement("a");a.textContent=c.quote;
            a.href="/static/evidence.html?version="+c.version+"&generation="+c.generation+"#block-"+c.block;li.append(a);
          }
        }
        for(const [fmt,label] of [["table","비교표"],["summary","요약"],["note","정리문"]]){
          const button=document.createElement("button");button.type="button";button.textContent=label+" 새 자료로 저장";
          button.onclick=async()=>{try{await api("/api/v1/assistant/history/"+record.id+"/save",{format:fmt});el("ai-status").textContent=label+" 저장 완료";}
          catch(e){el("ai-status").textContent=e.message;}};li.append(button);
        }
      }
      root.append(li);
    }
  }catch(e){if(request===historyRead)root.textContent=e.message;}
}
const historyPanel=el("history-toggle");
function refreshOpenHistory(){
  if(historyPanel.open && !document.hidden)loadHistory();
  else {historyRead++;el("answers").replaceChildren();}
}
historyPanel.ontoggle=refreshOpenHistory;
document.addEventListener("visibilitychange",refreshOpenHistory);
window.addEventListener("pageshow",event=>{if(event.persisted)refreshOpenHistory();});
function openLinkedHistory(){
  if(location.hash==="#history-toggle")historyPanel.open=true;
}
window.addEventListener("hashchange",openLinkedHistory);
openLinkedHistory();

el("retry-search").onclick=async()=>{
  const retry=el("retry-search"), restoreFocus=document.activeElement===retry;
  const ready=await run();
  if(!restoreFocus || document.activeElement!==document.body)return;
  if(ready)(el("exact").querySelector("button") || el("q")).focus();
  else if(!retry.hidden)retry.focus();
};

window.addEventListener("pageshow",event=>{
  if(event.persisted && history.state?.returnToRow)restoreRow(selectedButton,history.state.y||0);
});

el("clear-filters").onclick=()=>{
  const query=el("q").value;
  form.reset();
  el("q").value=query;
  el("q").focus();
};
