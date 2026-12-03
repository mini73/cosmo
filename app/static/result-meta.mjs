const states={ready:"완료",partial:"일부 추출",queued:"대기",running:"처리 중",failed:"실패",cancelled:"취소",unsupported:"미지원",link_only:"링크만 보관"};
export function statusLabel(value){return states[value]||value||"미확인";}
const koreanDate=new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Seoul",year:"numeric",month:"2-digit",day:"2-digit"});
export function resultMeta(row){
  const fields=[];
  if(row.origin==="file"){
    fields.push("원본 버전 "+(row.original_version||"미확인"));
    if(row.extraction_generation)fields.push("추출 "+row.extraction_generation+"회차");
  }else if(row.copy_revision)fields.push("수집 사본 "+row.copy_revision);
  const date = row.stored_at ? new Date(row.stored_at) : null;
  fields.push("저장일 "+(date && Number.isFinite(date.getTime()) ? koreanDate.format(date) : "미확인"));
  fields.push("출처 "+(row.provenance||"미확인"),"처리 상태 "+statusLabel(row.status));
  return fields.join(" · ");
}

export function evidenceHref(row) {
  if (!row.source) return null;
  if (row.origin === "file") {
    const params = new URLSearchParams({version: row.source, generation: row.generation || 0});
    return "/static/evidence.html?" + params + (row.block > 0 ? "#block-" + row.block : "");
  }
  if (row.origin === "link" && row.generation) return "/api/v1/links/" + encodeURIComponent(row.source) + "/copies/" + row.generation;
  return null;
}
