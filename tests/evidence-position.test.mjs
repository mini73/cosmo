import test from "node:test";
import assert from "node:assert/strict";
import {evidencePosition} from "../app/static/evidence-position.mjs";

const blocks=[{anchor:{line:1}},{anchor:{page:4}},{anchor:{page:4}}];
test("D06 two blocks on the same page retain their distinct positions",()=>{
  assert.deepEqual(evidencePosition(blocks,"#block-3"),{block:3,page:4});
});
test("D06 absent page metadata and an absent block are distinct",()=>{
  assert.deepEqual(evidencePosition(blocks,"#block-1"),{block:1,page:null});
  assert.equal(evidencePosition(blocks,"#block-4"),null);
  assert.equal(evidencePosition(blocks,"#block-0"),null);
});
test("D06 page with no blocks or page/block disagreement never selects a substitute",()=>{
  assert.equal(evidencePosition(blocks,"","9"),null);
  assert.equal(evidencePosition(blocks,"#block-3","2"),null);
  assert.deepEqual(evidencePosition(blocks,"","4"),{block:2,page:4});
  assert.equal(evidencePosition(blocks,""),null);
});
