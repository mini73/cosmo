import {confirmAction} from "./confirm-action.mjs";
import {reserveFiles,droppedEntries} from "./intake.mjs";
import {watchUploadReview} from "./review-context.mjs";

export function mountCollection(getToken) {
  const el = id=>document.getElementById(id);
  const report = message=>{el("collect-status").textContent=message;};
  const versions = new Map();
  const refreshReviews = new Set();
  function refreshUploadResults(){for(const refresh of refreshReviews)refresh();}
  window.addEventListener("focus",refreshUploadResults);
  document.addEventListener("visibilitychange",()=>{if(!document.hidden)refreshUploadResults();});
  const methods = document.querySelectorAll(".method-actions button");
  for (const button of methods) {
    button.onclick = () => {
      const opening = button.getAttribute("aria-expanded") !== "true";
      for (const choice of methods) {
        const panel = el(choice.getAttribute("aria-controls"));
        const active = opening && choice === button;
        choice.setAttribute("aria-expanded", String(active));
        panel.hidden = !active;
        if (active) (panel.querySelector("input") || panel).focus();
      }
    };
  }
  async function post(path,type,body,signal) {
    const res = await fetch(path,{method:"POST",headers:{"Content-Type":type,"X-CSRF-Token":getToken()},body,signal});
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "저장에 실패했습니다.");
    return data;
  }
  async function submit(entries) {
    try {
      const manifest = await reserveFiles(entries.map(entry=>({...entry,planner:el("planner-permit").checked})));
      await post("/api/v1/batches","application/json",JSON.stringify(manifest));
      for (const [i,item] of manifest.files.entries()) {
        const li=document.createElement("li");
        el("collected").append(li);
        async function uploadOne(){
        const controller=new AbortController();
        const stop=document.createElement("button");
        stop.type="button";stop.textContent="파일 전송 중단";
        stop.onclick=()=>controller.abort();
        li.replaceChildren(document.createTextNode(item.name+" "),stop);
        try {
          const data=await post("/api/v1/batches/"+manifest.key+"/files/"+item.key,"application/octet-stream",entries[i].file,controller.signal);
          const a=document.createElement("a");
          a.href="/api/v1/originals/"+data.version;
          a.textContent=(item.path || item.name)+" · 원본 열기";
          const review=document.createElement("span");
          li.replaceChildren(a," · ",review);
          const refresh=watchUploadReview(review,data.version,data.generation);
          refreshReviews.add(refresh);
          refresh();
          if (!versions.has(data.version)) {
            const option=new Option(item.name+" · "+data.version.slice(0,8),data.version);
            el("previous").add(option);
            versions.set(data.version,true);
          }
          report(item.name+" 저장 완료");
        } catch (error) {
          li.textContent=item.name+" · "+(controller.signal.aborted?"전송 중단 요청. 보관 자료에서 저장 상태를 확인해 주세요.":error.message);
          report(li.textContent);
          const retry=document.createElement("button");
          retry.type="button";retry.textContent="이 파일 다시 저장";
          retry.onclick=async()=>{retry.disabled=true;await uploadOne();if(el("history").open)await history();};
          li.append(retry);
        }
        }
        await uploadOne();
      }
      if(el("history").open)await history();
    } catch (error) {report(error.message);}
  }
  function add(entries) {
    const previous=el("previous").value;
    if (previous && entries.length !== 1) {report("새 버전은 파일 하나를 선택해 주세요.");return;}
    return submit(entries.map(entry=>({...entry,previous})));
  }
  for(const id of ["files","folder"]) el(id).onchange=e=>{
    const entries=Array.from(e.target.files,file=>({file,path:file.webkitRelativePath}));
    e.target.value="";
    if(entries.length) add(entries);
  };
  const panel=el("collection");
  panel.ondragover=e=>e.preventDefault();
  panel.ondrop=async e=>{
    e.preventDefault();
    try { await add(await droppedEntries(e.dataTransfer)); } catch(error) {report(error.message);}
  };
  el("note").onsubmit=e=>{
    e.preventDefault();
    const body=el("note-body").value;
    if(!body.trim()) {report("저장할 텍스트를 입력해 주세요.");el("note-body").focus();return;}
    add([{file:new File([body],(el("note-title").value.trim() || "메모")+".txt")}]);
  };
  function wantsCaption(url){try{return /\.(vtt|srt)$/i.test(new URL(url).pathname);}catch{return false;}}
  el("public-url").oninput=()=>{
    const caption=wantsCaption(el("public-url").value);
    el("caption-confirm").hidden=!caption;el("caption-rights").checked=false;el("caption-rights").required=caption;
  };
  el("url-form").onsubmit=async e=>{
    e.preventDefault();
    const url=el("public-url").value;
    const li=document.createElement("li");
    const state=document.createElement("span");
    const retry=document.createElement("button");
    retry.type="button"; retry.textContent="본문 다시 수집";
    const note=document.createElement("textarea");
    note.setAttribute("aria-label","링크 보충 텍스트");
    const save=document.createElement("button");
    save.type="button"; save.textContent="보충 텍스트 저장";
    let id;
    async function collect(){
      try{
        const rights=wantsCaption(url) && el("public-url").value===url && el("caption-rights").checked;
        if(wantsCaption(url) && !rights){report("같은 출처 URL과 자막 수집 권한을 확인해 주세요.");return;}
        const data=await post(id?"/api/v1/links/"+id+"/retry":"/api/v1/links","application/json",JSON.stringify({url,caption_rights:rights}));
        id=data.id; state.textContent=(data.title || url)+" · "+data.state;
        if(!data.error){
          const a=document.createElement("a");a.href="/api/v1/links/"+id+"/copies/"+data.revision;
          a.textContent="저장 당시 사본";li.append(a);
        }
        if(!li.isConnected){li.prepend(state,retry,note,save);el("collected").append(li);}
        report(data.error || data.state);
      }catch(error){report(error.message);}
    }
    retry.onclick=collect;
    save.onclick=async()=>{
      try{await post("/api/v1/links/"+id+"/notes","application/json",JSON.stringify({text:note.value}));report("보충 텍스트를 저장했습니다.");}
      catch(error){report(error.message);}
    };
    await collect();
  };
  const storageLabels={ready:"원본 저장됨",missing:"원본 누락",quarantined:"원본 격리됨"};
  const extractionLabels={ready:"본문 추출 완료",partial:"본문 일부 추출",running:"본문 추출 중",
    queued:"본문 추출 대기",failed:"본문 추출 실패",unsupported:"추출 미지원",cancelled:"본문 추출 취소"};
  let requestNumber=0;
  let refreshTimer;
  async function history(background=false){
    const request=++requestNumber;
    clearTimeout(refreshTimer);
    try{
      const res=await fetch("/api/v1/collection",background?{headers:{"X-Cosmo-Background":"1"}}:{});
      if(!res.ok) throw new Error("잠금을 해제한 뒤 다시 시도해 주세요.");
      const data=await res.json();
      if(request!==requestNumber || panel.hidden)return;
      const list=el("history-list");
      list.replaceChildren();
      el("stored-count").textContent="저장 확인 "+data.files.filter(f=>f.storage==="ready").length+"건";
      for(const f of data.files){
        const li=document.createElement("li");
        const title=document.createElement("a");
        title.href="/api/v1/originals/"+f.version;
        title.textContent=f.path || f.name;
        const stages=document.createElement("ul");
        stages.className="processing-stages";
        stages.setAttribute("role","list");
        stages.setAttribute("aria-label","처리 단계");
        const search=f.body_indexed?"본문 검색 가능":f.search==="색인됨"?"문서 정보만 검색 가능":"검색 준비 전";
        for(const label of [storageLabels[f.storage] || "원본 상태 확인 필요",
          extractionLabels[f.extraction] || "추출 상태 확인 필요",search]){
          const stage=document.createElement("li");
          stage.textContent=label;
          stages.append(stage);
        }
        const meta=document.createElement("small");
        meta.textContent="AI "+f.ai+" · 지도 "+f.map+" · "+f.retention;
        li.append(title,stages,meta);
        if(f.pending_proposals>0){
          const review=document.createElement("a");
          review.href="/static/brief.html?view=pending&source="+encodeURIComponent(f.version);
          review.textContent="제안 "+f.pending_proposals+"건 검토";
          li.append(review);
        }
        if(!versions.has(f.version)){
          el("previous").add(new Option(f.name+" · "+f.version.slice(0,8),f.version));
          versions.set(f.version,true);
        }
        const active=["queued","running"].includes(f.extraction);
        if(active || ["failed","partial","cancelled","unsupported"].includes(f.extraction)){
          const button=document.createElement("button");
          button.type="button";button.textContent=active?"추출 취소 (원본 보존)":"추출 재시도";
          button.onclick=async()=>{
            try{await post("/api/v1/extractions/"+f.version+"/"+(active?"cancel":"retry"),"application/json","{}");await history();}
            catch(error){report(error.message);}
          };
          li.append(button);
          if(active){
            const trash=document.createElement("button");trash.type="button";trash.textContent="취소하고 이 버전을 휴지통으로";
            trash.onclick=async()=>{
              if(!(await confirmAction("이 버전의 추출을 취소하고 원본을 휴지통으로 옮길까요?","휴지통으로 이동"))) return;
              try{await post("/api/v1/extractions/"+f.version+"/cancel","application/json",JSON.stringify({original:"trash"}));await history();}
              catch(error){report(error.message);}
            };
            li.append(trash);
          }
        }
        if(["partial","ready","failed","unsupported"].includes(f.extraction)){
          const open=document.createElement("a");
          open.href="/static/evidence.html?version="+f.version+"&generation="+f.generation;
          open.textContent="추출 "+f.generation+"세대 원문 위치";
          li.append(open);
        }
        list.append(li);
      }
      for(const link of data.links){
        const li=document.createElement("li");li.textContent=(link.title||link.url)+" · "+(link.error?"링크 전용":"링크");
        if(link.revision && !link.error){
          const a=document.createElement("a");a.href="/api/v1/links/"+link.id+"/copies/"+link.revision;a.textContent="사본 열기";li.append(a);
        }
        list.append(li);
      }
      if(data.files.some(f=>f.proposal_processing || ["queued","running"].includes(f.extraction)))refreshTimer=setTimeout(refreshWhileActive,2500);
    }catch(error){if(request===requestNumber)report(error.message);}
  }
  function refreshWhileActive(){
    if(!panel.hidden && el("history").open && !document.hidden){
      if(el("history-list").contains(document.activeElement))refreshTimer=setTimeout(refreshWhileActive,2500);
      else history(true);
    }
  }
  new MutationObserver(()=>{
    if(!panel.hidden)el("history").open=true;
  }).observe(panel,{attributes:true,attributeFilter:["hidden"]});
  document.addEventListener("visibilitychange",()=>{if(!document.hidden)refreshWhileActive();});
  el("history").ontoggle=()=>{if(el("history").open) history();};
  el("reload-history").onclick=()=>{refreshUploadResults();history();};
  panel.onpaste=e=>{
    const files=Array.from(e.clipboardData.files);
    if(files.length) {e.preventDefault();add(files.map(file=>({file})));return;}
    if(!["INPUT","TEXTAREA"].includes(e.target.tagName)){
      const body=e.clipboardData.getData("text/plain");
      if(body.trim()){e.preventDefault();add([{file:new File([body],"붙여넣기.txt")}]);}
    }
  };
}
