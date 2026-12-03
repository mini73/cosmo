import {api} from "./local-api.mjs";
export async function editor(version,generation){
  const form=document.getElementById("edit"),msg=document.getElementById("edit-status");
  let current,loading=false;
  const reload=document.getElementById("reload-edit");
  const rule=document.getElementById("rule"),merge=document.getElementById("merge");
  const fields=[...form.elements].filter(control=>control.name);
  const textValue=(record,name)=>Array.isArray(record.fields[name])?record.fields[name].join(", "):record.fields[name]||"";
  function enableForm(busy){
    loading=busy;
    form.setAttribute("aria-busy",String(busy));
    for(const control of form.elements)control.disabled=busy || (!current && control!==reload);
    for(const node of [rule,merge])for(const control of node.elements)control.disabled=busy;
  }
  async function load(preserveDraft=false){
    enableForm(true);
    try{
      const next=await api("/api/v1/files/"+version+"/edits");
      const changed=preserveDraft && current ? fields.filter(control=>control.value!==textValue(current,control.name)) : [];
      const conflict=changed.some(control=>{
        const server=textValue(next,control.name);
        return server!==textValue(current,control.name) && server!==control.value;
      });
      if(!conflict){
        for(const control of fields)if(!changed.includes(control))control.value=textValue(next,control.name);
        current=next;
      }
      document.getElementById("suggestions").textContent=next.suggestions.map(([label,origin,reason])=>label+" · "+origin+" · "+reason).join("\n");
      document.getElementById("doc-proposals").textContent=document.getElementById("suggestions").textContent || "기록된 분류 제안이 없습니다.";
      msg.textContent=conflict?"편집 중인 항목이 서버에서도 바뀌었습니다. 입력값을 유지했습니다. 최신 편집 열기로 확인해 주세요.":
        "사용자 편집 "+next.revision+"판"+(changed.length?" · 작성 중인 입력을 유지했습니다.":"");
      document.getElementById("rules").textContent=next.rules.map(r=>r.join(" · ")).join("\n");
    }finally{enableForm(false);}
  }
  async function save(undo){
    if(!current || loading)return;
    try{
      const fields=Object.fromEntries(new FormData(form));
      for(const k of ["classification","tags","bundles","excluded","topics","courses","projects"])
        fields[k]=fields[k].split(",").map(v=>v.trim()).filter(Boolean);
      enableForm(true);
      msg.textContent="편집을 저장하는 중입니다.";
      await api("/api/v1/files/"+version+"/edits",{revision:current.revision,fields,undo});
      await load();
    }catch(e){
      msg.textContent=e.status===409?e.message+" 입력한 내용은 유지했습니다. 최신 편집 열기로 확인해 주세요.":e.message;
    }finally{enableForm(false);}
  }
  form.onsubmit=e=>{e.preventDefault();save(false);};
  document.getElementById("undo").onclick=()=>save(true);
  reload.onclick=()=>load().catch(e=>msg.textContent=e.message);
  for(const [node,url] of [[rule,"/api/v1/files/"+version+"/rules"],[merge,"/api/v1/tags/merge"]]){
    node.onsubmit=async e=>{
      e.preventDefault();
      if(loading)return;
      const body=Object.fromEntries(new FormData(node));
      if(node===rule)body.excluded=rule.elements.excluded.checked;
      enableForm(true);
      try{await api(url,body);await load(true);}
      catch(e){msg.textContent=e.message;}
      finally{enableForm(false);}
    };
  }
  const permission=document.getElementById("permission");
  permission.onsubmit=async e=>{
    e.preventDefault();const body=Object.fromEntries(new FormData(permission));
    Object.assign(body,{version,generation:Number(generation),background:permission.elements.background.checked,allowed:e.submitter.value==="allow"});
    try{msg.textContent=(await api("/api/v1/assistant/permission",body)).message;}catch(err){msg.textContent=err.message;}
  };
  document.getElementById("doc-context").ontoggle=async e=>{
    if(!e.target.open)return;
    try{
      const data=await api("/api/v1/files/"+version+"/context");
      const summaries=document.getElementById("doc-summaries");
      summaries.textContent=data.summaries.length?"":"기록된 AI 요약이 없습니다.";
      for(const item of data.summaries) for(const part of item.answer.parts){
        const p=document.createElement("p");p.className="generated-summary";p.textContent=part.text;summaries.append(p);
        for(const c of part.citations){
          const a=document.createElement("a");a.textContent=c.quote;
          a.href="/static/evidence.html?version="+c.version+"&generation="+c.generation+"#block-"+c.block;summaries.append(a);
        }
      }
      const links=document.getElementById("doc-relations");links.textContent=data.relations.length?"":"기록된 근거 관계가 없습니다.";
      for(const relation of data.relations){
        const li=document.createElement("li"),a=document.createElement("a");
        a.textContent=relation.kind+" · "+(relation.name||relation.version);
        a.href=relation.generation?"/static/evidence.html?version="+relation.version+"&generation="+relation.generation:"/api/v1/originals/"+relation.version;
        li.append(a);links.append(li);
      }
    }catch(err){msg.textContent=err.message;}
  };
  await load();
}
