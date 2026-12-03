import {api} from "./local-api.mjs";
import {reserveFiles} from "./intake.mjs";

export function wordEditor(version, format) {
  const el = id => document.getElementById(id);
  const form = el("word-values"), apply = el("word-apply"), status = el("word-status");
  let candidate, revision = 0;
  function clear() {
    revision++; candidate = null; apply.disabled = true;
    el("word-diff").textContent = ""; status.textContent = "";
  }
  form.oninput = clear;
  el("word-cancel").onclick = () => { clear(); form.reset(); };
  el("word-copy").hidden = false;
  form.onsubmit = async e => {
    e.preventDefault(); clear();
    const generation = revision;
    const values = Object.fromEntries(new FormData(form));
    try {
      const {csrf} = await api("/api/v1/status");
      const res = await fetch("/api/v1/originals/"+version+"/office-copy",{method:"POST",
        headers:{"Content-Type":"application/json","X-CSRF-Token":csrf},body:JSON.stringify(values)});
      if (!res.ok) throw Error((await res.json()).error || "사본 생성 실패");
      const file = new File([await res.blob()],"편집 사본."+format);
      const batch = await reserveFiles([{file,previous:version}]);
      batch.files[0].require_current = true;
      if (revision !== generation) return;
      candidate = {file,batch,csrf}; apply.disabled = false;
      el("word-diff").textContent = values.old+" → "+values.new;
    } catch (err) { if (generation===revision) status.textContent = err.message; }
  };
  apply.onclick = async () => {
    if (!candidate) return;
    const {file,batch,csrf} = candidate;
    apply.disabled = true; form.inert = true; el("word-cancel").disabled = true;
    try {
      await api("/api/v1/batches",batch);
      const res = await fetch("/api/v1/batches/"+batch.key+"/files/"+batch.files[0].key,{
        method:"POST",headers:{"Content-Type":"application/octet-stream","X-CSRF-Token":csrf},body:file});
      if (!res.ok) throw Error((await res.json()).error || "저장 실패");
      clear(); status.textContent = "새 버전을 저장했습니다.";
    } catch (err) { status.textContent = err.message; apply.disabled = false; }
    finally { form.inert = false; el("word-cancel").disabled = false; }
  };
}
