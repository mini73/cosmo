export async function reserveFiles(entries) {
  if (!entries.length || entries.length > 200 ||
      entries.some(({file})=>file.size > 200_000_000) ||
      entries.reduce((sum,{file})=>sum+file.size,0)>1_000_000_000)
    throw new Error("파일당 200MB, 한 번에 200개·1GB까지 선택해 주세요.");
  const files = [];
  for (const {file,path,previous,planner} of entries) {
    const bytes = await crypto.subtle.digest("SHA-256",await file.arrayBuffer());
    const sha256 = Array.from(new Uint8Array(bytes), b=>b.toString(16).padStart(2,"0")).join("");
    files.push({key:crypto.randomUUID(),name:file.name,size:file.size,sha256,
      ...(planner ? {planner:true} : {}), ...(file.type ? {mime:file.type.split(";")[0]} : {}), ...(path ? {path} : {}), ...(previous ? {previous} : {})});
  }
  return {key:crypto.randomUUID(),files};
}

export async function droppedEntries(transfer) {
  const roots = Array.from(transfer.items || [], item=>item.webkitGetAsEntry?.()).filter(Boolean);
  if (!roots.length) return Array.from(transfer.files,file=>({file}));
  const entries = [];
  async function visit(entry) {
    if (entry.isFile) {
      const file = await new Promise((ok,fail)=>entry.file(ok,fail));
      entries.push({file,path:entry.fullPath.slice(1)});
      if (entries.length > 200) throw new Error("한 번에 200개까지 추가할 수 있습니다.");
    } else if (entry.isDirectory) {
      const reader = entry.createReader();
      for (;;) {
        const children = await new Promise((ok,fail)=>reader.readEntries(ok,fail));
        if (!children.length) break;
        for (const child of children) await visit(child);
      }
    }
  }
  for (const root of roots) await visit(root);
  return entries;
}
