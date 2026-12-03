import {datePicker} from "./pickers.mjs";
import {evidencePosition} from "./evidence-position.mjs";
import {statusLabel} from "./result-meta.mjs";
import {api} from "./local-api.mjs";
import {reserveFiles} from "./intake.mjs";
import {wordEditor} from "./word-editor.mjs";
import {editor} from "./editor.mjs";
import {showReviewContext} from "./review-context.mjs";
document.querySelectorAll('input[type="date"]').forEach(datePicker);
const params=new URLSearchParams(location.search);
const version=params.get("version"),generation=params.get("generation");
const limits=document.getElementById("limits");
async function show(){
  const back=document.getElementById("back-search");
  const from=new URL(document.referrer||location.href);
  if(from.origin===location.origin && ["/static/space.html","/static/brief.html","/static/calendar.html"].includes(from.pathname)){
    back.href=from.pathname;back.textContent=({"/static/space.html":"지도로 돌아가기","/static/brief.html":"비서로 돌아가기","/static/calendar.html":"일정으로 돌아가기"})[from.pathname];
    back.onclick=e=>{e.preventDefault();history.back();};
  }
  const fromLensReview=params.get("review")==="1" && from.origin===location.origin && ["/static/brief.html","/static/calendar.html"].includes(from.pathname);
  const lensAnchor=fromLensReview?location.hash:null;
  if(fromLensReview){
    back.textContent="검토로 돌아가기";
    back.onclick=e=>{e.preventDefault();window.close();};
  }
  if(from.origin===location.origin && from.pathname==="/static/search.html")back.onclick=e=>{e.preventDefault();history.back();};
  if(!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(version) || !/^(0|[1-9]\d*)$/.test(generation)){
    document.getElementById("document-proposals").textContent="자료 위치를 확인할 수 없습니다.";
    throw new Error("자료 위치를 확인해 주세요.");
  }
  const original=document.getElementById("original");
  function originalAvailable(){
    original.href="/api/v1/originals/"+version;original.hidden=false;
  }
  const panel=document.getElementById("document-proposals");
  const context=showReviewContext(panel,version,generation,true).then(name=>{
    if(name){document.getElementById("source-name").textContent=" · "+name;originalAvailable();}
    return !!name;
  }).catch(()=>{panel.textContent="제안 상태 확인 불가";return false;});
  editor(version,generation).catch(e=>document.getElementById("edit-status").textContent=e.message);
  if(generation==="0"){
    const found=await context;
    limits.textContent=found?"저장된 근거 블록이 없습니다. 원본을 내려받을 수 있습니다.":"원본 버전을 확인할 수 없습니다.";
    return;
  }
  const retry=document.getElementById("retry-source");
  async function loadExtraction(retrying){
    limits.textContent="원문을 불러오는 중입니다.";
    retry.hidden=true;
    const data=await api("/api/v1/extractions/"+version+"/"+generation);
    originalAvailable();
    const source=document.getElementById("source");
    source.textContent=[data.format.toUpperCase(),"추출 "+generation+"회차",statusLabel(data.status),data.blocks.length+"블록"].join(" · ");
    source.title="원본 버전 "+version;
    const omissions=(data.omissions||[]).join(" · ") || (data.blocks.length?"":"저장된 근거 블록이 없습니다.");
    limits.textContent=omissions;
    if(["docx","pptx","xlsx"].includes(data.format)) wordEditor(version,data.format);
    const list=document.getElementById("blocks");
    const pages=new Set();
    for(const [index,block] of data.blocks.entries()){
      const row=document.createElement("li");row.id="block-"+(index+1);
      const anchor=document.createElement("a");anchor.href="#"+row.id;
      const location=block.anchor||{};
      const labels={page:"쪽",line:"줄",slide:"슬라이드",sheet:"시트",paragraph:"문단",row:"행",column:"열",cell:"셀"};
      const fields=Object.entries(location).filter(([,value])=>value!=null)
        .map(([key,value])=>labels[key]?value+" "+labels[key]:key+" "+value);
      anchor.textContent=["블록 "+(index+1),...fields].join(" · ");
      if(lensAnchor==="#"+row.id){
        row.dataset.lensEvidence="";
        const marker=document.createElement("span");marker.className="lens-origin";marker.textContent="Lens 근거";anchor.append(" ",marker);
      }
      if(params.has("page")){
        const url=new URL(window.location.href);url.searchParams.delete("page");url.hash=row.id;anchor.href=url.href;
      }
      const page=location.page;
      if(page!=null && !pages.has(page)){
        pages.add(page);
        const jump=document.createElement("a");
        jump.textContent=page+"쪽";jump.href=anchor.href;
        document.getElementById("page-index").append(jump);
      }
      const body=document.createElement("p");body.textContent=block.text;
      row.append(anchor,body);
      if(location.attachment || location.collectible){
        const link=document.createElement("a");
        link.href="/api/v1/extractions/"+version+"/"+generation+"/blocks/"+(index+1)+"/member";
        link.textContent="내부 원본 내려받기";row.append(link);
        if(location.member && block.text === location.member){
          const save=document.createElement("button");save.type="button";save.textContent="이 항목을 별도 자료로 수집";
          save.onclick=async()=>{
            save.disabled=true;
            try{
              const response=await fetch(link.href);
              if(!response.ok) throw Error("내부 항목을 읽지 못했습니다.");
              const file=new File([await response.blob()],location.member.split("/").at(-1));
              const batch=await reserveFiles([{file,path:version+"/"+location.member}]);
              await api("/api/v1/batches",batch);
              const {csrf}=await api("/api/v1/status");
              const stored=await fetch("/api/v1/batches/"+batch.key+"/files/"+batch.files[0].key,{
                method:"POST",headers:{"Content-Type":"application/octet-stream","X-CSRF-Token":csrf},body:file});
              if(!stored.ok) throw Error("개별 수집 실패");
              save.textContent="수집 완료";
            }catch(err){limits.textContent=err.message;save.disabled=false;}
          };
          row.append(save);
        }
      }
      if(Array.isArray(location.bbox)){
        const show=document.createElement("button");show.type="button";show.textContent="원문 영역 열기";
        show.onclick=()=>{
          const image=document.createElement("img");image.alt="원문에서 강조한 근거 위치";
          image.src="/api/v1/extractions/"+version+"/"+generation+"/blocks/"+(index+1)+"/region.png";
          image.onload=()=>{show.hidden=true;};
          image.onerror=()=>{image.remove();limits.textContent="원문 영역을 열 수 없습니다.";};
          row.append(image);
        };
        row.append(show);
      }
      list.append(row);
    }
    function markLocation(){
      list.querySelector('[aria-current="location"]')?.removeAttribute("aria-current");
      const pos=evidencePosition(data.blocks,location.hash,params.get("page"));
      const block=pos?document.getElementById("block-"+pos.block):null;
      const page=pos?.page;
      limits.textContent=omissions;
      for (const link of document.getElementById("page-index").children) {
        if (page != null && link.textContent === page + "쪽") link.setAttribute("aria-current","page");
        else link.removeAttribute("aria-current");
      }
      if (block) block.setAttribute("aria-current","location");
      else if (location.hash || params.has("page")) limits.textContent = ["정확한 원문 위치 확인 필요",omissions].filter(Boolean).join(" · ");
      return block;
    }
    window.addEventListener("hashchange",markLocation);
    if(location.hash || params.has("page")){
      const target=markLocation();
      if(params.get("review")==="1"){
        if(!target){limits.textContent="정확한 원문 위치 확인 필요";return limits;}
        target.tabIndex=-1;
        if(!retrying)target.focus();
      }
      if(!retrying)target?.scrollIntoView({block:"nearest"});
      return target?.querySelector("a") || limits;
    }
    return list.querySelector("a") || limits;
  }
  async function loadOrRetry(retrying=false){
    const restoreFocus=retrying && document.activeElement===retry;
    let destination;
    try{destination=await loadExtraction(retrying);}
    catch(error){
      const reason=error.status===404?"요청한 원본 버전과 추출 회차를 찾을 수 없습니다.":error.message;
      limits.textContent=reason+" 원문을 다시 불러올 수 있습니다.";
      retry.hidden=false;destination=retry;
    }
    if(restoreFocus && document.activeElement===document.body){
      if(destination===limits)limits.tabIndex=-1;
      destination.focus();
    }
  }
  retry.onclick=()=>loadOrRetry(true);
  await loadOrRetry();
}
show().catch(error=>{limits.textContent=error.message;});
