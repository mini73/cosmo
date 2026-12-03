import test from 'node:test';
import assert from 'node:assert/strict';
import {approvalResult} from '../app/static/planner-overview.mjs';

test('D08 a committed request still owns its approval after a calendar edit',()=>{
  const item={id:'recorded-item',proposal:'original-proposal',fields:{title:'수정된 일정'}};
  const other={id:'another-item',proposal:'other-proposal',fields:{title:'수정된 일정'}};
  const items=[other,item];
  assert.deepEqual(approvalResult(items,item.proposal,item.id),{item,confirmedByRequest:true});
  assert.deepEqual(approvalResult(items,item.proposal,null),{item,confirmedByRequest:false});
  assert.deepEqual(approvalResult(items,item.proposal,other.id),{item,confirmedByRequest:false});
  assert.equal(approvalResult(items,'missing',item.id),null);
});
