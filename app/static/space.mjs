import {bindMotionPreference} from "./motion.mjs";
import {api} from "./local-api.mjs";
import {Navigation,visible,matches,camera,framePositions} from "./space-state.mjs";
import {statusLabel} from './result-meta.mjs';
import {createScene,groupColor,formatMark,filePosition} from "./space-scene.mjs";
const el=id=>document.getElementById(id),nav=new Navigation(history.state?.map),s=nav.state;
let data,scene,onlyList=localStorage.getItem("gyeol-list")==="1",error="",flat=false,auto=false,edgeRows=[],token=0,edgeLimit=12,docLimit=50;
let edgeMessage="";
let detail=null,detailMessage="",detailSerial=0;

let down=null,last=0,frame=0;const keys=new Set();
bindMotionPreference([el("reduce")],reduced=>{
  el("rotate").disabled=reduced;
  if(reduced){auto=false;el("rotate").setAttribute("aria-pressed","false");}
});
const directory=el("directory"),originalParent=directory.parentElement;
function btn(title,fn){const b=document.createElement("button");b.type="button";b.textContent=title;b.onclick=fn;return b;}
function url(d){return d.link?(d.generation?"/api/v1/links/"+d.version+"/copies/"+d.generation:null):"/static/evidence.html?version="+d.version+"&generation="+d.generation;}
function save(){history.replaceState({map:structuredClone(s),layout:data.layout,focus:document.activeElement?.dataset.open,detailFocus:document.activeElement===el("selection-open"),scroll:scrollY,flat,edgeLimit,docLimit,scope:el("scope").value,kind:el("kind").value},"");}
function open(d){const target=url(d);if(!target){el("reason").textContent="저장된 본문 사본이 없습니다.";return;}save();location.assign(target);}
function showMode(){
  const list=onlyList||!!error;el("canvas").hidden=list;
  el("display").textContent=list?"3D 보기":"목록 보기";
  const parent=list?el("fallback"):originalParent;if(parent!==directory.parentElement)parent.append(directory);
  el("reason").textContent=error ? error+" 목록으로 전환했습니다." : (list?"목록 보기":"");
}
function render(){
  if(!data)return;
  el("q").value=s.query;
  const docs=visible(data.documents,s),all=data.documents;
  el("counts").textContent="전체 "+data.count+"건 · 표시 "+docs.length+"건 · 숨김 "+(data.count-docs.length)+"건 · 배치 "+data.layout;
  const tabs=el("crumbs"),categories=new Map();
  for(const d of all)for(const name of new Set(d.paths.map(p=>p[0])))categories.set(name,(categories.get(name)||0)+1);
  const previousTab=tabs.contains(document.activeElement)?document.activeElement.dataset.category:null;
  const tab=(name,label)=>{
    const button=btn(label,()=>go(name?[name]:[]));
    button.dataset.category=name;button.setAttribute("aria-pressed",String((s.path[0]||"")===name));
    return button;
  };
  tabs.replaceChildren(tab("","전체"),...[...categories].map(([name,count])=>tab(name,name+" "+count)));
  if(previousTab!=null)[...tabs.children].find(b=>b.dataset.category===previousTab)?.focus({preventScroll:true});
  const groups=new Set();
  for(const d of docs)for(const p of d.paths)if(matches(p,s)&&p.length>s.path.length)groups.add(p[s.path.length]);
  el("groups").replaceChildren(...[...groups].map(name=>btn(name,()=>go([...s.path,name]))));
  el("group-section").hidden=!s.path.length || !groups.size;
  el("legend").replaceChildren();
  for(const name of [...new Set(all.flatMap(d=>d.paths.map(p=>p[0])))].sort()){
    const label=document.createElement("label"),check=document.createElement("input");check.type="checkbox";check.checked=!s.hidden.includes(name);
    check.onchange=()=>{s.hidden=check.checked?s.hidden.filter(x=>x!==name):[...s.hidden,name];render();};
    label.style.borderBottom="3px solid "+groupColor(name);label.append(check,name);el("legend").append(label);
  }
  el("format-legend").textContent="형식 표식 · "+[...new Set(all.map(formatMark))].sort().join(" · ");
  const listed=docs.slice(0,docLimit);
  const chosen=docs.find(d=>d.id===s.selected);
  if(chosen && !listed.includes(chosen))listed.push(chosen);
  const focused=document.activeElement;
  const focusKey=focused?.dataset.open?"open":focused?.dataset.select?"select":null;
  const focusedDoc=focusKey && focused.closest("#docs") && focused.dataset[focusKey];
  el("docs").replaceChildren(...listed.map(d=>{
    const li=document.createElement("li"),title=document.createElement("strong");title.textContent=d.title;
    if(d.id===s.selected)li.setAttribute("aria-current","true");
    const a=btn("열기",()=>open(d.id===s.selected && s.target?.document===d.id?{...d,...s.target}:d)),b=btn("공간에서 선택",()=>choose(d.id));
    a.dataset.open=d.id;b.dataset.select=d.id;for(const x of [a,b])x.setAttribute("aria-label",d.title+" "+d.format+" "+d.id+" "+x.textContent);
    li.append(title,formatMark(d),a,b);return li;
  }));
  el("more-docs").hidden=docLimit>=docs.length;
  const selected=all.find(d=>d.id===s.selected);
  el("detail-extra").hidden=!selected;
  el("selection").textContent=selected?"선택 · "+selected.title+(docs.includes(selected)?"":" · 현재 필터로 숨김"):"선택한 자료 없음";
  el("selection-path").textContent=selected?.paths.map(path=>path.join(" › ")).join(" · ") || "";
  const hidden=selected && !docs.includes(selected);
  el("show-selection").hidden=!hidden;
  el("detail-title").textContent=selected?.title||"자료를 선택하세요";
  el("detail-status").textContent=detail?"처리 상태 · "+statusLabel(detail.status):detailMessage;
  el("detail-preview").textContent=detail?"미리보기 · "+(detail.preview||"저장된 본문 없음"):"";
  el("detail-summary").textContent=detail?"저장된 요약 · "+(detail.summary||"없음"):"";
  const source=selected && (s.target?.document===selected.id?{...selected,...s.target}:selected);
  const link=el("selection-open"),target=source && detail && url(source);
  link.hidden=!target;
  if(target){link.href=target;link.textContent=selected.link?"수집된 사본 열기":"원문 열기";link.onclick=event=>{
    if(source.link || !source.generation || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey){save();return;}
    event.preventDefault();readOriginal(source);
  };}
  else link.removeAttribute("href");

  const memberships=docs.flatMap(d=>d.paths.filter(p=>matches(p,s)).map(p=>({source:"group:"+(p[s.path.length]||p.at(-1)),target:d.id,kind:"membership",reason:p.join(" → ")+" 소속",method:"분류"})));
  const inScope=new Set(docs.map(d=>d.id));
  const allowed=new Set(all.filter(d=>d.paths.some(p=>!s.hidden.includes(p[0]))).map(d=>d.id));
  const visibleEdges=[...edgeRows.filter(e=>allowed.has(e.source)&&allowed.has(e.target)&&
    ((inScope.has(e.source)&&inScope.has(e.target))||(inScope.has(s.selected)&&(e.source===s.selected||e.target===s.selected)))),...memberships];
  const edges=visibleEdges.filter(e=>
    (el("scope").value==="all" || e.source===s.selected || e.target===s.selected)&&(!el("kind").value||el("kind").value===e.kind));
  const sourceReasons=[...new Set(edgeRows.filter(e=>e.source===s.selected || e.target===s.selected).map(e=>e.reason))];
  const reasons=edgeMessage || sourceReasons.slice(0,3).join(" / ") || "문서 간 관계 없음";
  el("detail-reasons").textContent=selected && detail ? "연결 이유 · "+reasons+" · 분류 소속: "+selected.paths.map(p=>p.join(" › ")).join(" / "):"";
  const shown=edges.slice(0,edgeLimit);
  const ambient=visible(all,{...s,path:[]});
  const drawn=new Map([...ambient.slice(0,docLimit),...docs.slice(0,docLimit)].map(d=>[d.id,d]));
  if(chosen)drawn.set(chosen.id,chosen);
  const diagramEdges=edgeRows.filter(e=>drawn.has(e.source)&&drawn.has(e.target)&&(!el("kind").value||e.kind===el("kind").value));
  scene?.build([...drawn.values()],diagramEdges,s.selected,s.path,flat);
  el("edges").replaceChildren(...shown.map(e=>{
    const li=document.createElement("li"),names=new Map(all.map(d=>[d.id,d.title]));
    const type={membership:"소속",reference:"명시 참조 →",similar:"유사성 추정 ⋯"}[e.kind];
    li.append(btn([names.get(e.source)||e.source.slice(6),type,names.get(e.target)||e.target].join(" "),()=>{
      el("proof").textContent=e.reason+" · "+e.method;
      if(e.block){const a=document.createElement("a");a.textContent=" 근거 열기";a.href="/static/evidence.html?version="+e.version+"&generation="+e.generation+"#block-"+e.block;a.onclick=save;el("proof").append(a);}
    }));return li;
  }));
  el("edge-count").textContent="관계 "+shown.length+"개 표시 · "+(edges.length-shown.length)+"개 숨김";
  el("more").hidden=shown.length>=edges.length;el("undo").disabled=!data.can_undo;el("back").disabled=!s.history.length;
  el("cancel").disabled=!nav.pending;el("free").textContent=nav.free?"자유 이동 나가기":"자유 이동 시작";showMode();
  if(focusedDoc)el("docs").querySelector("[data-"+focusKey+"="+CSS.escape(focusedDoc)+"]")?.focus({preventScroll:true});
}
async function edges(){
  const id=++token,selected=s.selected;
  el("proof").replaceChildren();edgeRows=[];edgeMessage="관계 확인 중";render();

  try{const result=await api("/api/v1/map/relations");
    if(id===token){edgeRows=result.edges;edgeMessage="";render();}
  }catch(e){if(id===token){edgeMessage="관계 확인 실패 · "+e.message;render();}}
}
async function choose(id){
  stopFocus();
  s.selected=id;delete s.target;
  el("proof").replaceChildren();
  await loadDetail();

}
const reader=el("map-original");
let readerRequest=0,readerScroll=0;
async function readOriginal(doc){
  const request=++readerRequest;
  readerScroll=window.scrollY;save();
  el("map-original-title").textContent=doc.title;
  el("original-state").textContent="원문을 불러오는 중입니다.";
  el("original-blocks").replaceChildren();el("full-original").href=url(doc);
  reader.showModal();
  try{
    const result=await api("/api/v1/extractions/"+doc.version+"/"+doc.generation);
    if(request!==readerRequest || !reader.open)return;
    const nodes=result.blocks.map(block=>{
      const line=document.createElement("p");line.textContent=block.text;return line;
    });
    el("original-blocks").replaceChildren(...nodes);
    el("original-state").textContent=(result.omissions||[]).join(" · ") || (nodes.length?"":"표시할 본문이 없습니다.");
  }catch(error){if(reader.open && request===readerRequest)el("original-state").textContent=error.message;}
}
reader.addEventListener("close",()=>{
  readerRequest++;el("original-blocks").replaceChildren();el("selection-open").focus({preventScroll:true});
  window.scrollTo({top:readerScroll,behavior:"instant"});
});
el("full-original").onclick=()=>{save();history.replaceState({...history.state,scroll:readerScroll,detailFocus:true},"");};
async function loadDetail(){
  const serial=++detailSerial;
  const selected=data.documents.find(d=>d.id===s.selected);
  detail=null;
  detailMessage=s.selected && !selected?"선택한 자료를 찾을 수 없습니다.":"";
  if(!selected){render();return;}
  const source=s.target?.document===selected.id?s.target:selected;
  detailMessage="선택 자료를 불러오는 중";render();
  try{
    const result=await api("/api/v1/map/documents/"+selected.id+"/detail?"+new URLSearchParams({version:source.version,generation:source.generation}));
    if(serial!==detailSerial || s.selected!==selected.id)return;
    detail=result;detailMessage="";
  }catch(e){
    if(serial!==detailSerial || s.selected!==selected.id)return;
    detailMessage=e.status===404?"요청한 자료 버전 또는 회차를 찾을 수 없습니다.":e.message;
    if(e.status===404)s.selected=null;
  }
  render();
}
el("show-selection").onclick=()=>{s.hidden=[];s.query="";s.path=[];render();};
function stopFocus(){
  if(nav.pending){const pose={...s.camera};nav.cancel();s.camera=pose;}
  el("cancel").disabled=true;
}
function go(path){
  const from={...s.camera};
  if(nav.pending)nav.cancel();
  if(path.length && path.length===s.path.length && path.every((part,i)=>part===s.path[i]))return;
  const id=nav.begin(path), start=performance.now();
  const points=visible(data.documents,{...s,path}).slice(0,docLimit).map(d=>filePosition(d,flat));
  const goal=path.length?framePositions(points,from,canvas.clientWidth/(canvas.clientHeight||1)):camera();
  el("cancel").disabled=false;
  function step(now){
    if(nav.pending?.id!==id)return;
    const t=el("reduce").checked?1:Math.min(1,(now-start)/480),ease=t*t*(3-2*t);
    for(const key of Object.keys(goal))s.camera[key]=from[key]+(goal[key]-from[key])*ease;
    if(t<1)requestAnimationFrame(step);else{nav.finish(id,goal);loadDetail();}
  }
  requestAnimationFrame(step);
}
function cancel(){nav.cancel();keys.clear();if(nav.free)nav.exitFree();render();}
el("cancel").onclick=cancel;el("back").onclick=()=>{stopFocus();nav.back();loadDetail();edges();};el("home").onclick=()=>go([]);
el("query").onsubmit=e=>{e.preventDefault();render();};el("q").oninput=e=>{s.query=e.target.value;render();};
el("clear").onclick=()=>{s.query="";render();};el("reveal").onclick=()=>{s.hidden=[];render();};
el("more").onclick=()=>{edgeLimit+=20;render();};el("more-docs").onclick=()=>{docLimit+=50;render();};
el("scope").onchange=render;el("kind").onchange=render;
el("display").onclick=()=>{stopFocus();onlyList=!el("canvas").hidden;localStorage.setItem("gyeol-list",onlyList?"1":"0");if(!onlyList&&!scene)initScene();render();};
el("front").onclick=()=>{stopFocus();flat=true;Object.assign(s.camera,{yaw:0,pitch:0,z:0});render();};
el("depth").onclick=()=>{stopFocus();flat=false;s.camera.pitch=.12;render();};
function syncFull(){
  const expanded=!!document.fullscreenElement||el("stage").classList.contains("expanded");
  const detail=document.querySelector(".map-detail");
  const parent=expanded?el("stage"):document.querySelector(".map-columns");
  if(detail.parentElement!==parent)parent.append(detail);
  const controls=el("camera-tools");
  if(expanded)el("stage").append(controls);else document.querySelector(".map-cols").parentElement.append(controls);
  el("full").setAttribute("aria-pressed",String(expanded));el("full").textContent=expanded?"창으로 복귀":"전체 화면";
}
document.addEventListener("fullscreenchange",syncFull);
el("full").onclick=async()=>{
  const stage=el("stage");
  if(stage.classList.contains("expanded")){stage.classList.remove("expanded");el("reason").textContent="";syncFull();return;}
  if(document.fullscreenElement){await document.exitFullscreen();return;}
  try{await stage.requestFullscreen();}
  catch{stage.classList.add("expanded");el("reason").textContent="브라우저 전체 화면 권한이 없어 현재 창을 가득 채웠습니다.";syncFull();}
};
function zoom(f){stopFocus();s.camera.radius=Math.min(160,Math.max(3,s.camera.radius*f));}
el("near").onclick=()=>zoom(.8);el("far").onclick=()=>zoom(1.25);
el("rotate").onclick=()=>{auto=!auto;el("rotate").setAttribute("aria-pressed",String(auto));};
el("free").onclick=()=>{stopFocus();if(nav.free){nav.exitFree();keys.clear();}else{nav.enterFree();el("canvas").focus();}render();};
el("stop").onclick=()=>{stopFocus();keys.clear();auto=false;el("rotate").setAttribute("aria-pressed","false");};
function move(key,amount){
  stopFocus();
  const c=s.camera,a=c.yaw,dx=Math.sin(a)*amount,dz=Math.cos(a)*amount;
  if(key==="w"){c.x-=dx;c.z-=dz;}if(key==="s"){c.x+=dx;c.z+=dz;}
  if(key==="a"){c.x-=dz;c.z+=dx;}if(key==="d"){c.x+=dz;c.z-=dx;}
  if(key==="q")c.y-=amount;if(key==="e")c.y+=amount;
}
for(const [k,label] of Object.entries({w:"앞",s:"뒤",a:"왼쪽",d:"오른쪽",q:"아래",e:"위"}))
  el("directions").append(btn(label,()=>{if(nav.free)move(k,Number(el("speed").value));}));
document.addEventListener("keydown",e=>{
  if(e.key==="Escape"){if(reader.open)return;if(el("stage").classList.contains("expanded"))el("full").click();else cancel();return;}
  if(!nav.free||e.target.closest("input,textarea,select,dialog,[contenteditable=true]"))return;
  const k=e.key.toLowerCase();if(["w","a","s","d","q","e","shift"].includes(k)){if(!e.repeat)keys.add(k);e.preventDefault();}
});
document.addEventListener("keyup",e=>keys.delete(e.key.toLowerCase()));window.addEventListener("blur",()=>keys.clear());
document.addEventListener("focusin",e=>{if(e.target.closest("input,textarea,select,dialog"))keys.clear();});
const canvas=el("canvas");
canvas.onpointerdown=e=>{stopFocus();down={x:e.clientX,y:e.clientY,moved:false};canvas.setPointerCapture(e.pointerId);};
canvas.onpointermove=e=>{if(!down)return;const dx=e.clientX-down.x,dy=e.clientY-down.y;down.moved||=Math.abs(dx)+Math.abs(dy)>1;
  if(e.shiftKey||e.buttons===2){s.camera.x-=dx*.05;s.camera.y+=dy*.05;}
  else{
    const c=s.camera,offset=()=>[c.radius*Math.cos(c.pitch)*Math.sin(c.yaw),c.radius*Math.sin(c.pitch),c.radius*Math.cos(c.pitch)*Math.cos(c.yaw)];
    const old=offset();c.yaw-=dx*.009;c.pitch=Math.max(-1.45,Math.min(1.45,c.pitch+dy*.009));
    if(nav.free){const next=offset();c.x+=old[0]-next[0];c.y+=old[1]-next[1];c.z+=old[2]-next[2];}
  }
  down.x=e.clientX;down.y=e.clientY;};
canvas.onpointerup=e=>{if(down&&!down.moved)scene?.pick(e.clientX,e.clientY);down=null;};canvas.onpointercancel=()=>down=null;
canvas.oncontextmenu=e=>e.preventDefault();canvas.addEventListener("wheel",e=>{e.preventDefault();zoom(Math.exp(Math.sign(e.deltaY)*.1));},{passive:false});
function initScene(){try{scene=createScene(canvas,choose,msg=>{
  const canvasFocused=document.activeElement===canvas;
  scene=null;error=msg;render();
  if(canvasFocused){
    const selectedButton=s.selected && el("docs").querySelector('[data-select="'+CSS.escape(s.selected)+'"]');
    (selectedButton || el("display")).focus();
  }
});error="";}catch{scene=null;error=globalThis.THREE?"WebGL을 시작할 수 없습니다.":"로컬 3D 라이브러리를 읽지 못했습니다.";}}
function tick(now){const dt=Math.min(.05,(now-last)/1000);last=now;
  if(scene&&!onlyList){if(auto&&!nav.pending)s.camera.yaw+=dt*Number(el("speed").value)*.1;
    if(nav.free)for(const k of keys)move(k,dt*Number(el("speed").value)*(keys.has("shift")?12:4));scene.render(s.camera);}
  frame=requestAnimationFrame(tick);
}
async function reload(){data=await api("/api/v1/map");await Promise.all([loadDetail(),edges()]);}
for(const [id,op] of [["rearrange","rearrange"],["undo","undo"]])el(id).onclick=async()=>{try{await api("/api/v1/map/layout/"+op,{layout:data.layout});await reload();}catch(e){el("reason").textContent=e.message;}};
(async()=>{const saved=history.state;flat=saved?.flat||false;edgeLimit=saved?.edgeLimit||12;docLimit=saved?.docLimit||50;
  if(saved?.scope)el("scope").value=saved.scope;if(saved?.kind)el("kind").value=saved.kind;
  if(!saved?.map){
    const params=new URLSearchParams(location.search),document=params.get("document");
    if(params.get("scope")==="all")el("scope").value="all";
    if(document){s.selected=document;s.target={document,version:params.get("version"),generation:params.get("generation")};}
  }
  if(!onlyList)initScene();await reload();if(saved?.layout&&saved.layout!==data.layout)el("reason").textContent="배치가 변경되어 현재 자료 위치를 다시 표시했습니다.";
  if(saved?.detailFocus && !el("selection-open").hidden)el("selection-open").focus({preventScroll:true});
  else if(saved?.focus)document.querySelector("[data-open="+CSS.escape(saved.focus)+"]")?.focus({preventScroll:true});
  if(saved)scrollTo(0,saved.scroll||0);frame=requestAnimationFrame(tick);
})().catch(e=>el("reason").textContent=e.message);
