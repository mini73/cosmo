let csrf;
export async function api(path,body,{background=false}={}){
  if(body!==undefined && !csrf) csrf=(await api("/api/v1/status")).csrf;
  const response=await fetch(path,body===undefined?{headers:background?{"X-Cosmo-Background":"1"}:{}}:{method:"POST",headers:{"Content-Type":"application/json","X-CSRF-Token":csrf},body:JSON.stringify(body)});
  if(response.status===401)window.dispatchEvent(new Event("cosmo-session-required"));
  const data=await response.json().catch(()=>({}));
  if(!response.ok) throw Object.assign(new Error(data.error || (response.status===401?"홈에서 잠금을 해제해 주세요.":"요청에 실패했습니다.")),{data,status:response.status});
  if(body!==undefined && (path.startsWith("/api/v1/planner/") || /^\/api\/v1\/assistant\/(pause|resume|disconnect)$/.test(path))){
    window.dispatchEvent(new Event("cosmo-updated"));
  }
  return data;
}
