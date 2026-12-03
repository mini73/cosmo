import assert from "node:assert/strict";
import test from "node:test";
import {preparedCount, orderAssignments, savePreparation} from "../app/static/assignment-review.mjs";

const item=(id,date,checks,done=false)=>({id,revision:5,fields:{domain:"과제",kind:"deadline",title:id,date,checks,done}});
const unchecked={text:"검증표",done:false};
test("준비 개수와 과제 우선순위, 이전 빈 목록",()=>{
 const rows=[item("empty",null,undefined),item("ready","2026-12-01",[{...unchecked,done:true}]),item("late","2026-12-03",[unchecked]),item("first","2026-12-02",[unchecked])];
 assert.deepEqual(orderAssignments(rows).map(x=>x.id),["first","late","ready","empty"]);
 assert.deepEqual(preparedCount(rows[0]),{ready:0,total:0});
});
test("준비 체크는 동일 수정 버전으로 저장하고 원본이나 전체 완료를 바꾸지 않는다",async()=>{
 const row=item("a",null,[unchecked]);
 await savePreparation(row,0,true,async(path,body)=>{
   assert.equal(path,"/items/a/edit");assert.equal(body.revision,5);
   assert.equal(body.fields.done,false);assert.equal(body.fields.checks[0].done,true);
 });
 await assert.rejects(savePreparation(row,0,true,async()=>{throw Error("충돌");}),/충돌/);
 assert.equal(row.fields.checks[0].done,false);
});
