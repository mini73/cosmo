import assert from "node:assert/strict";
import test from "node:test";
import {localQuestionAllowed,nextDeadline} from "../app/static/planner-overview.mjs";
test("D07 only a selected domain can submit a local question, a disallowed selection stays blocked",()=>{
  assert.equal(localQuestionAllowed("전체",null),false);
  assert.equal(localQuestionAllowed("과제",{allowed:false}),false);
  assert.equal(localQuestionAllowed("과제",{allowed:true}),true);
  assert.equal(localQuestionAllowed("업무",null),true);
});
test("D07 the upcoming deadline tile uses only confirmed unfinished dated deadlines",()=>{
  const rows=[["마감 전","deadline","2026-12-01",false],["무기한","deadline",null,false],["과제","task","2026-12-04",false],["완료","deadline","2026-12-04",true],["다음 마감","deadline","2026-12-05",false]];
  const items=rows.map(([title,kind,date,done])=>({fields:{title,kind,date,done}}));
  assert.deepEqual(nextDeadline(items,"2026-12-04"),{title:"다음 마감",date:"2026-12-05",days:1});
  assert.equal(nextDeadline(items,"2026-12-06"),null);
});
