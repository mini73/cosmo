import {api} from "./local-api.mjs";

const pendingReads=new WeakMap();
export async function showReviewContext(panel,version,generation,displayEmpty=false){
  const key=version+"/"+generation;
  panel.dataset.key=key;
  panel.replaceChildren();
  const read=api("/api/v1/planner/sources/"+key+"/review-context");
  pendingReads.set(panel,read);
  const current=()=>panel.dataset.key===key && pendingReads.get(panel)===read;
  let data;
  try {data=await read;} catch(error){if(current())throw error;return;}
  if(!current())return;
  if(data.pending?.length){
    const title=document.createElement("strong"),link=document.createElement("a");
    title.textContent=data.pending[0];
    link.href="/static/brief.html?"+new URLSearchParams({view:"pending",source:version,generation});
    link.textContent="승인 대기 "+data.pending.length+"건 검토";
    panel.replaceChildren(title," · ",link);
  }else if(displayEmpty){
    panel.textContent=({ready:"이 회차에 승인 대기 제안이 없습니다.",disabled:"이 자료는 Lens 검토를 허용하지 않았습니다.",processing:"이 회차의 제안을 확인하고 있습니다."})[data.status] || "이 추출 회차의 제안 상태를 확인할 수 없습니다.";
  }
  return data.name;
}

// Each upload keeps the version and extraction generation returned by its own POST.
export function watchUploadReview(panel,version,generation){
  let latest=0,timer;
  async function refresh(){
    const request=++latest;
    clearTimeout(timer);
    if(!panel.isConnected || document.hidden)return;
    panel.textContent="Lens 대기 수 미조회";
    try{
      const data=await api("/api/v1/planner/sources/"+version+"/"+generation+"/review-context",undefined,{background:true});
      if(request!==latest || !panel.isConnected)return;
      if(data.status==="processing"){
        panel.textContent="처리 중 · Lens 대기 수 미조회";
        timer=setTimeout(refresh,2500);
      }else if(data.status==="ready"){
        if(!data.pending.length){panel.textContent="Lens 대기 0건";return;}
        const link=document.createElement("a");
        link.href="/static/brief.html?"+new URLSearchParams({view:"pending",source:version,generation});
        link.textContent="Lens 대기 "+data.pending.length+"건 검토";
        panel.replaceChildren(link);
      }else{
        panel.textContent=data.status==="disabled"?"Lens 자료 허용 꺼짐":"해당 추출 회차의 대기 수 미조회";
      }
    }catch{
      if(request!==latest || !panel.isConnected)return;
      const retry=document.createElement("button");
      retry.type="button";retry.textContent="대기 수 다시 확인";retry.onclick=refresh;
      panel.replaceChildren("Lens 대기 수 미조회 · ",retry);
    }
  }
  return refresh;
}
