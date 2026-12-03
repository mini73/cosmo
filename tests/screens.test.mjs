import test from "node:test";
import assert from "node:assert/strict";
import {screenActions} from "../app/static/actions.mjs";
test("mounting and empty input emit nothing; selection and approval are distinct", () => {
  const calls = [];
  const actions = screenActions(event => calls.push(event));
  screenActions(event => calls.push(event));
  actions.addFile(null);
  assert.deepEqual(calls, []);
  actions.selectResult("U001");
  actions.approve("R001", 2);
  assert.deepEqual(calls, [{type:"preview",documentId:"U001"},{type:"approve",suggestionId:"R001",revision:2}]);
});
