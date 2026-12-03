// Keep the native modal in the top layer until its own fade ends.
export function dismissDialog(dialog, {duration, schedule = setTimeout, cancel = clearTimeout} = {}) {
  if (!dialog.open || dialog.dataset.closing !== undefined) return;
  const doc = dialog.ownerDocument;
  const seconds = duration === undefined ? parseFloat(getComputedStyle(dialog).transitionDuration) : duration / 1000;
  if (!(seconds > 0) || doc.hidden) {
    dialog.close();
    return;
  }
  const controller = new AbortController();
  const options = {signal: controller.signal};
  dialog.dataset.closing = "";
  const timer = schedule(finish, 900);
  function cleanup() {
    controller.abort();
    cancel(timer);
    delete dialog.dataset.closing;
  }
  function finish() {
    cleanup();
    if (dialog.open) dialog.close();
  }
  dialog.addEventListener("transitionend", event => {
    if (event.target === dialog && !event.pseudoElement && event.propertyName === "opacity") finish();
  }, options);
  dialog.addEventListener("close", cleanup, options);
  doc.addEventListener("visibilitychange", () => { if (doc.hidden) finish(); }, options);
}

export function bindMotionPreference(inputs,changed=()=>{}){
  const system=matchMedia("(prefers-reduced-motion: reduce)");
  function update(){
    const app=localStorage.getItem("gyeol-motion")==="1";
    const reduced=app||system.matches;
    document.documentElement.toggleAttribute("data-reduce-motion",app);
    for(const input of inputs){input.checked=reduced;input.disabled=system.matches;}
    changed(reduced);
  }
  for(const input of inputs)input.addEventListener("change",()=>{
    localStorage.setItem("gyeol-motion",input.checked?"1":"0");update();
  });
  system.addEventListener("change",update);
  window.addEventListener("storage",event=>{if(!event.key||event.key==="gyeol-motion")update();});
  update();
}
