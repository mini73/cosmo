import {api} from "./local-api.mjs";

const output=document.getElementById("analysis-state");
const preview=document.getElementById("preview-ai-status");
function show(text) {
  output.textContent=text;
  if(preview)preview.textContent=text;
}
let request=0;
export async function refreshAnalysisState(){
  const id=++request;
  try{
    const state=await api("/api/v1/assistant/state",undefined,{background:true});
    if(id!==request)return;
    let account="구독 상태 확인 불가";
    if(state.connection_known)account=state.connected?"구독 연결됨":"구독 미연결";
    show([account,state.message,"전송 "+state.dispatches+"회"].join(" · "));
  }catch(error){
    if(id===request)show("새 AI 분석 상태 확인 불가 · "+error.message);
  }
}
window.addEventListener("pageshow",refreshAnalysisState);
window.addEventListener("focus",refreshAnalysisState);
