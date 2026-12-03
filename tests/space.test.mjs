import test from "node:test";
import assert from "node:assert/strict";
import {Navigation,visible} from "../app/static/space-state.mjs";
test("cancel restores camera, filters and history without accepting stale completion",()=>{
 const n=new Navigation();n.state.query="보안";n.state.camera.x=3;
 const old=structuredClone(n.state),id=n.begin(["학교"]);
 n.state.camera.x=9;n.cancel();assert.deepEqual(n.state,old);assert.equal(n.finish(id),false);
 const next=n.begin(["학교"]);n.finish(next);assert.deepEqual(n.state.path,["학교"]);n.back();assert.deepEqual(n.state,old);
});
test("multi-membership counts each document once and keeps pending formats",()=>{
 const a={id:"a",title:"U005",paths:[["학교"],["개인"]]},b={id:"b",title:"잠김",paths:[["미분류"]]};
 const nav=new Navigation();assert.equal(visible([a,b],nav.state).length,2);
 nav.state.hidden=["개인"];assert.deepEqual(visible([a,b],nav.state),[a,b]);nav.state.path=["개인"];assert.deepEqual(visible([a,b],nav.state),[]);
});
