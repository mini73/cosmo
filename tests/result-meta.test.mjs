import assert from "node:assert/strict";
import test from "node:test";
import {resultMeta,evidenceHref} from "../app/static/result-meta.mjs";

test("D04 identifies the original version independently of extraction and formats a stored date in Korea",()=>{
  const meta=resultMeta({origin:"file",original_version:"v-two",extraction_generation:7,stored_at:"2026-11-30T18:00:00Z",provenance:"합성.txt",status:"partial"});
  for(const expected of ["원본 버전 v-two","추출 7회차","저장일 2026-12-01","출처 합성.txt","처리 상태 일부 추출"])assert.ok(meta.includes(expected));
});
test("D04 copy revisions belong to the saved URL snapshot",()=>{
  const copy=resultMeta({origin:"link",original_version:null,copy_revision:2,generation:2,provenance:"합성 링크",status:"ready"});
  assert.match(copy,/수집 사본 2/); assert.doesNotMatch(copy,/원본 버전|추출 .*회차/);
});
test("D04 unknown date, version and status stay unknown without inventing a location",()=>{
  const meta=resultMeta({origin:"file",stored_at:"invalid",generation:9});
  assert.match(meta,/원본 버전 미확인/); assert.match(meta,/저장일 미확인/); assert.match(meta,/처리 상태 미확인/);
  assert.doesNotMatch(meta,/추출 9회차/);
  assert.match(resultMeta({origin:"link",status:"link_only"}),/링크만 보관/);
});

test("A file with no extraction still opens its original, a link without a saved copy does not",()=>{
  assert.equal(evidenceHref({origin:"file",source:"ver",generation:0}),"/static/evidence.html?version=ver&generation=0");
  assert.equal(evidenceHref({origin:"file",source:"ver",generation:4,block:3}),"/static/evidence.html?version=ver&generation=4#block-3");
  assert.equal(evidenceHref({origin:"link",source:"link",generation:null}),null);
});
