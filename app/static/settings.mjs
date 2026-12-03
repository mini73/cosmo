import {mountCollection} from './collect.mjs';
const message = document.getElementById('auth-status');
const password=document.getElementById("owner-password");
const visibility=document.getElementById("show-password");
function maskPassword(){
  password.type="password";
  visibility.setAttribute("aria-pressed","false");
}
visibility.onclick=()=>{
  if(password.type==="text"){maskPassword();return;}
  password.type="text";
  visibility.setAttribute("aria-pressed","true");
};
const confirmation=document.getElementById("confirm-password");
const mismatch=document.getElementById("confirm-error");
document.getElementById("setup").oninput=()=>{
  confirmation.removeAttribute("aria-invalid");
  mismatch.textContent="";
};
let csrf, authAttempted = false, navigating = false;
async function command(path, body) {
  const feedback=path==="/setup"?document.getElementById("setup-feedback"):path==="/login"?message:document.getElementById("system-status");
  if (path !== "/login") feedback.textContent="";
  delete feedback.dataset.outcome;
  const options = body ? {method: "POST", headers: {"Content-Type":"application/json","X-CSRF-Token":csrf || ""}, body: JSON.stringify(body)} : {};
  try {
    const response = await fetch(path, options);
    const data = await response.json();
    if (!response.ok) {
      if (response.status === 401 && path === "/api/v1/status") throw new Error("준비 상태를 보려면 먼저 잠금을 해제해 주세요.");
      if (path === "/login" && data.error === "인증 실패") throw new Error("인증 실패. 비밀번호를 확인하고 다시 시도해 주세요.");
      throw new Error(data.error || "다시 시도해 주세요.");
    }
    if (data.csrf) csrf = data.csrf;
    if(data.registered){
      document.getElementById("registration").open=false;
      password.focus();
    }
    if(path==="/login"){
      if (!data.csrf) throw new Error("잠금 해제를 확인할 수 없습니다. 다시 시도해 주세요.");
      navigating = true;
      location.replace("/static/home.html");
      return;
    }
    (data.registered?message:feedback).textContent = data.state ? [data.state, ...data.actions].join(" · ") :
      data.registered ? "등록했습니다. 잠금을 해제해 주세요." : data.locked ? "잠겼습니다." : "잠금을 해제했습니다.";
  } catch (error) {
    feedback.dataset.outcome="error";
    feedback.textContent = error.message;
    if (path === "/login") password.focus();
  }
}
for (const [id, path] of [["unlock","/login"],["setup","/setup"]]) {
  const form = document.getElementById(id);
  form.addEventListener("submit", async e => {
    e.preventDefault();
    if (form.getAttribute("aria-busy") === "true") return;
    if(id==="setup" && confirmation.value!==form.elements.password.value){
      mismatch.textContent="두 비밀번호가 다릅니다.";
      confirmation.setAttribute("aria-invalid","true");
      confirmation.focus();
      return;
    }
    maskPassword();
    const data = Object.fromEntries(new FormData(form));
    form.reset();
    if (path === "/login") authAttempted = true;
    const submit = form.querySelector("button[type=submit]");
    form.setAttribute("aria-busy", "true");
    submit.disabled = true;
    if (path === "/login") message.textContent = "잠금 해제를 확인하고 있습니다.";
    try { await command(path, data); }
    finally {
      if (!navigating) {
        form.removeAttribute("aria-busy");
        submit.disabled = false;
      }
    }
  });
}
document.getElementById("status").onclick = () => command("/api/v1/status");

function openSubscription(){
  if(location.hash==="#subscription" && !document.getElementById("collection").hidden){
    subscription.open=true;
    subscription.scrollIntoView();
  }
}
window.addEventListener("hashchange",openSubscription);
mountCollection(()=>csrf);
fetch("/api/v1/status").then(async response=>{
  if(response.ok){
    const session = await response.json();
    if(authAttempted || !session.csrf) return;
    csrf = session.csrf;
    document.getElementById("collection").hidden=false;
    openSubscription();
  }
}).catch(()=>{});

const subscription=document.getElementById("subscription");
const start=document.getElementById("subscription-start"),disconnect=document.getElementById("subscription-disconnect");
const result=document.getElementById("subscription-status");
async function subscriptionAction(action){
  const {api}=await import("./local-api.mjs");
  start.disabled=disconnect.disabled=true;
  try{
    const removal=action==="disconnect"?await api("/api/v1/assistant/disconnect",{}):null;
    if(action==="start"){
      const {url}=await api("/api/v1/subscription/start",{});
      if(new URL(url).origin!=="https://auth.openai.com")throw Error("인증 주소를 확인할 수 없습니다.");
      location.assign(url);return;
    }
    const status=await api("/api/v1/subscription/state",{});
    result.textContent=status.connected?(status.plan_granted?"구독 연결됨":"계정 연결됨 · 구독 권한 없음"):
      status.requires_signin?"연결 만료 · 재로그인 필요":"계정 미연결";
    if(removal?.revoked===false)result.textContent+=" · ChatGPT 설정에서 앱 권한 해제를 확인해 주세요.";
    start.hidden=status.connected;disconnect.hidden=!status.connected && !status.requires_signin;
  }catch(e){result.textContent=e.message;}finally{start.disabled=disconnect.disabled=false;}
}
subscription.ontoggle=()=>{if(subscription.open)subscriptionAction("state");};
start.onclick=()=>subscriptionAction("start");
disconnect.onclick=()=>subscriptionAction("disconnect");
