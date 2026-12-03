import test from "node:test";
import assert from "node:assert/strict";
import { reserveFiles } from "../app/static/intake.mjs";

test("manifest keeps relative source and hashes exact bytes",async()=>{
  const file = new File(["abc"],"a.txt");
  const result = await reserveFiles([{file,path:"folder/a.txt"}]);
  assert.equal(result.files[0].path,"folder/a.txt");
  assert.equal(result.files[0].sha256,"ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
});
