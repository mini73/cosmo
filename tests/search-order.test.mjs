import assert from "node:assert/strict";
import test from "node:test";
import {searchSequence} from "../app/static/search-order.mjs";

const deferred=()=>Promise.withResolvers();
test("D05 latest result wins even when the previous request finishes after it",async()=>{
  const a=deferred(), b=deferred();
  const sequence=searchSequence(key=>key==="a"?a.promise:b.promise);
  const older=sequence.load("a"),newer=sequence.load("b");
  b.resolve(["B"]);assert.deepEqual(await newer,["B"]);a.resolve(["A"]);assert.equal(await older,undefined);
});
test("D05 fresh input invalidates an in-flight result before the next request starts",async()=>{
  const a=deferred();const sequence=searchSequence(()=>a.promise);
  const older=sequence.load("a");sequence.invalidate();a.resolve(["A"]);
  assert.equal(await older,undefined);
});
test("D05 stale errors cannot replace a new result and the current failure remains observable",async()=>{
  const a=deferred(), b=deferred();const sequence=searchSequence(key=>key==="a"?a.promise:b.promise);
  const older=sequence.load("a"),newer=sequence.load("b");
  a.reject(new Error("old failure"));assert.equal(await older,undefined);
  b.reject(new Error("current failure"));await assert.rejects(newer,/current failure/);
});
