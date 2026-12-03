import {api} from "./local-api.mjs";
const params=new URLSearchParams(location.search);
history.replaceState(null,"","/auth/callback");
const message=document.getElementById("result");
try{
  const args={};
  for(const key of ["state","code","client_id","error"]){
    const values=params.getAll(key);
    if(values.length>1)throw Error("중복된 로그인 응답입니다.");
    if(values.length) args[key]=values[0];
  }
  const result=await api("/api/v1/subscription/finish",args);
  message.textContent=result.cancelled?"로그인이 취소되었습니다.":result.plan_granted?
    "ChatGPT 구독 권한을 확인했습니다. 자료 외부 전송과 AI 호출은 차단 상태입니다.":"계정이 연결되었습니다. 구독 사용 권한은 확인되지 않았습니다.";
}catch(e){
  message.textContent="연결하지 못했습니다. "+e.message;
  document.getElementById("retry").hidden=false;
}
