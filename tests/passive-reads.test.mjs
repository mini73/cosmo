import test from "node:test";
import assert from "node:assert/strict";
import {api} from "../app/static/local-api.mjs";

test("automatic refresh requests opt into a read without renewing the session",async t=>{
  const calls=[];
  t.mock.method(globalThis,"fetch",async (path,options)=>{
    calls.push({path,headers:new Headers(options.headers)});
    return new Response('{"pending":0}',{headers:{"Content-Type":"application/json"}});
  });
  await api("/api/v1/planner",undefined,{background:true});
  await api("/api/v1/planner");
  assert.equal(calls[0].headers.get("X-Cosmo-Background"),"1");
  assert.equal(calls[1].headers.has("X-Cosmo-Background"),false);
});
