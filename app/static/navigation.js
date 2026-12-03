(()=>{
function syncMotion() {
  try { document.documentElement.toggleAttribute("data-reduce-motion", localStorage.getItem("gyeol-motion") === "1"); }
  catch { /* OS motion preferences still apply when browser storage is unavailable. */ }
}
syncMotion();
window.addEventListener("storage", event => {
  if (event.key === "gyeol-motion" || event.key === null) syncMotion();
});
const path=location.pathname==="/static/index.html"?"/":location.pathname;
const host=document.currentScript;
host.insertAdjacentHTML("beforebegin",`<nav class="side" id="intake-nav" aria-label="주요 메뉴"><a class="brand" href="/static/home.html" aria-label="Cosmo 오늘의 궤도"><svg class="emblem" width="30" height="30" viewBox="0 0 48 48" aria-hidden="true" focusable="false"><path d="M39 24A15 15 0 1 1 29.13 9.9" fill="none" stroke="#8e7cff" stroke-width="4.6" stroke-linecap="round"/><circle cx="15.4" cy="36.29" r="3.9" fill="#eef0ff" stroke="#0d1020" stroke-width="2.6"/><circle cx="10.41" cy="17.66" r="3.1" fill="#eef0ff" stroke="#0d1020" stroke-width="2.6"/><circle cx="41.61" cy="11.67" r="2.9" fill="#eef0ff"/></svg><span class="wm" aria-hidden="true">Cosmo</span></a><a href="/static/home.html"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><ellipse cx="12" cy="12" rx="9.5" ry="4.2" transform="rotate(-24 12 12)"/><circle cx="12" cy="12" r="2.6"/></svg>오늘의 궤도</a><a href="/"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M20.5 12A8.5 8.5 0 1 1 16.9 5"/><path d="M12 8.5v7M8.5 12h7"/><circle cx="19.6" cy="6.2" r="1.3" fill="currentColor" stroke="none"/></svg>자료 추가</a><a href="/static/search.html"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg>자료 검색</a><a href="/static/space.html"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="6" cy="17" r="2.2"/><circle cx="12" cy="6" r="2.2"/><circle cx="18" cy="15" r="2.2"/><path d="M7.2 15l3.7-7M13.4 7.8l3.4 5.4"/></svg>자료 지도</a><a href="/static/brief.html" class="lens-link"><svg class="lens" width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="8.5" fill="none" stroke="#f2c66d" stroke-width="1.9"/><circle cx="13.6" cy="10.4" r="3.6" fill="#f2c66d"/></svg>Lens 비서<span class="vh"> (개인비서)</span><small id="pending-badge"></small></a><a href="/static/calendar.html"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><rect x="3.5" y="5" width="17" height="16" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>일정</a><span class="sep" aria-hidden="true"></span><a href="/static/retention.html"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><rect x="3" y="4" width="18" height="5" rx="1.5"/><path d="M5 9v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9M10 13h4"/></svg>보관 관리</a><a href="/static/settings.html"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="3.2"/><path d="M12 2.5v3M12 18.5v3M4.6 4.6l2.1 2.1M17.3 17.3l2.1 2.1M2.5 12h3M18.5 12h3M4.6 19.4l2.1-2.1M17.3 6.7l2.1-2.1"/></svg>설정</a><div class="session-tools"><a id="rail-lens" href="/static/settings.html">Lens 상태 확인</a><span id="rail-owner-state"></span></div>${path==="/"?"":'<button id="lock" type="button">잠그기</button>'}</nav>`);
const menu=document.getElementById("intake-nav");
for(const link of menu.querySelectorAll("a:not(.brand):not(#rail-lens)")){
  if(new URL(link.href).pathname===path)link.setAttribute("aria-current","page");
}
const railButton=document.createElement("button");
railButton.type="button";railButton.className="rail-toggle";
menu.querySelector(".brand").after(railButton);
function railMode(compact){
  menu.classList.toggle("compact",compact);
  railButton.setAttribute("aria-expanded",String(!compact));
  railButton.textContent=compact?"»":"«";
  railButton.title=compact?"사이드바 펼치기":"사이드바 접기";
  railButton.setAttribute("aria-label",railButton.title);
}
for(const link of menu.querySelectorAll("a[href]:not(#rail-lens)")){
  link.title=link.getAttribute("aria-label")||link.textContent.trim();
}
railMode(localStorage.getItem("cosmo-compact-rail")==="1");
railButton.onclick=()=>{
  const compact=!menu.classList.contains("compact");
  localStorage.setItem("cosmo-compact-rail",compact?"1":"0");railMode(compact);
};
const publicViews=["/static/demo.html","/auth/callback","/static/subscription-callback.html"];
const badge=menu.querySelector("#pending-badge"),owner=menu.querySelector("#rail-owner-state"),lens=menu.querySelector("#rail-lens");
if(publicViews.includes(path)){
  badge.hidden=true;menu.querySelector(".session-tools").hidden=true;menu.querySelector("#lock")?.remove();return;
}
const channel = typeof BroadcastChannel === "function" ? new BroadcastChannel("cosmo-local-state") : null;
const intentKey = "gyeol-pending-lock";
const shell = menu.closest(".shell");
let pending = "", sending = false, expired = false, serial = 0, sessionCheck = 0;
const active = () => path !== "/" || !shell.hidden;
function savedIntent() {
  try { return localStorage.getItem(intentKey) || ""; } catch { return ""; }
}
function storeIntent(id) {
  try { localStorage.setItem(intentKey, id); } catch { /* BroadcastChannel still covers open tabs. */ }
}
function finishIntent(id) {
  try { if (localStorage.getItem(intentKey) === id) localStorage.removeItem(intentKey); } catch {}
}

const veil = document.createElement("dialog");
veil.id = "session-veil";
veil.setAttribute("aria-labelledby", "session-notice");
veil.innerHTML = '<p id="session-notice" role="status"></p><button type="button" hidden></button>';
veil.addEventListener("cancel", event => event.preventDefault());
const notice = veil.firstElementChild, retry = veil.lastElementChild;
function cover(text, action) {
  document.documentElement.setAttribute("data-session-covered", "");
  notice.textContent = text;
  retry.hidden = !action;
  retry.textContent = pending ? "잠금 다시 시도" : "다시 확인";
  retry.onclick = action || null;
  if (!veil.isConnected) document.body.append(veil);
  if (!veil.open) veil.showModal();
}
function uncover() {
  document.documentElement.removeAttribute("data-session-covered");
  if (veil.open) veil.close();
  veil.remove();
}
function expire() {
  if (expired) return;
  expired = true;
  if (pending) finishIntent(pending);
  ++sessionCheck;
  cover("잠겼습니다.");
  window.dispatchEvent(new Event("cosmo-locked"));
  location.replace("/");
}
function clearRail() {
  ++serial;
  badge.textContent = "";
  badge.removeAttribute("aria-label");
  owner.textContent = "";
  lens.textContent = "Lens 상태 미조회";
}
async function refresh() {
  if (expired || pending || document.hidden || !active()) return;
  const id = ++serial;
  try {
    const response = await fetch("/api/v1/navigation", {cache:"no-store"});
    if (id !== serial || pending || expired) return;
    if (response.status === 401) { expire(); return; }
    if (!response.ok) throw Error();
    const result = await response.json();
    if (id !== serial || pending || expired) return;
    badge.textContent = result.pending > 0 ? String(result.pending) : "";
    if (result.pending > 0) badge.setAttribute("aria-label", "검토 대기 " + result.pending + "건");
    else badge.removeAttribute("aria-label");
    owner.textContent = "잠금 해제됨";
    lens.textContent = {paused:"Lens · 일시 정지",waiting:"Lens · 대기 중",blocked:"Lens · 호출 차단"}[result.lens] || "Lens 상태 미조회";
  } catch {
    if (id === serial) { clearRail(); owner.textContent = "상태 확인 필요"; }
  }
}
function announce(text) {
  const region = document.getElementById("session-feedback") || document.createElement("p");
  region.id = "session-feedback";
  region.setAttribute("role", "alert");
  region.className = "note";
  region.textContent = text;
  if (!region.isConnected) shell.querySelector(".main")?.prepend(region);
}
function pendingLock(id) {
  pending = id;
  ++sessionCheck;
  clearRail();
  cover("잠그는 중입니다.", sending ? null : requestLock);
}
async function verify(errorMessage = "") {
  if (expired || pending || !active()) return;
  const id = ++sessionCheck;
  cover("잠금 상태를 확인하고 있습니다.");
  try {
    const response = await fetch("/api/v1/session", {cache:"no-store"});
    if (id !== sessionCheck || expired || pending) return;
    if (response.status === 401) { expire(); return; }
    if (response.status !== 204) throw Error();
    uncover();
    if (errorMessage) announce(errorMessage);
    refresh();
  } catch {
    if (id === sessionCheck && !expired && !pending) {
      cover("잠금 상태를 확인할 수 없습니다. 연결을 확인해 주세요.", () => verify(errorMessage));
    }
  }
}
async function recoverLock(id) {
  if (pending !== id || expired) return;
  pending = "";
  if (!active()) { uncover(); return; }
  await verify("잠그지 못했습니다. 다시 잠가 주세요.");
}
async function requestLock() {
  if (sending || expired) return;
  sending = true;
  const id = crypto.randomUUID();
  storeIntent(id);
  pendingLock(id);
  channel?.postMessage({locking:id});
  try {
    const {api} = await import("./local-api.mjs");
    const result = await api("/lock", {});
    if (!result.locked) throw Error();
    finishIntent(id);
    channel?.postMessage("locked");
    expire();
  } catch {
    // A newer attempt in another tab must keep its cover even if this POST failed.
    if (pending !== id || (savedIntent() && savedIntent() !== id)) return;
    // A lost POST response can mean the server actually locked. Recheck before exposing a view.
    finishIntent(id);
    channel?.postMessage({recheck:id});
    await recoverLock(id);
  } finally {
    sending = false;
  }
}
function changed() {
  refresh();
  window.dispatchEvent(new Event("cosmo-data-changed"));
}
window.addEventListener("storage", event => {
  if (event.key !== intentKey || expired) return;
  if (event.newValue) pendingLock(event.newValue);
  else if (event.oldValue) recoverLock(event.oldValue);
});
if (channel) channel.onmessage = ({data}) => {
  if (data === "locked") { if (active() || pending) expire(); }
  else if (data === "changed") changed();
  else if (data?.locking && !expired) pendingLock(data.locking);
  else if (data?.recheck) recoverLock(data.recheck);
};
window.addEventListener("cosmo-updated", () => { channel?.postMessage("changed"); changed(); });
window.addEventListener("cosmo-session-required", () => { if (active() || pending) expire(); });
window.addEventListener("pagehide", () => {
  ++sessionCheck;
  clearRail();
  if (active()) cover("잠금 상태를 확인하고 있습니다.");
});
function resume() {
  if (expired) return;
  const current = savedIntent();
  if (current) { pendingLock(current); return; }
  if (pending) { pendingLock(pending); return; }
  if (active()) verify();
}
window.addEventListener("pageshow", event => { if (event.persisted) resume(); });
document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    ++sessionCheck;
    clearRail();
    if (!pending && active()) cover("잠금 상태를 확인하고 있습니다.");
  } else resume();
});
window.addEventListener("focus", refresh);
setInterval(refresh, 15000);
document.addEventListener("click", event => {
  if (event.target.closest("#lock,[data-lock-session]")) requestLock();
});
if (path === "/") {
  new MutationObserver(() => { if (active()) refresh(); else clearRail(); }).observe(shell, {attributes:true,attributeFilter:["hidden"]});
}
resume();
})();
