import test from 'node:test';
import assert from 'node:assert/strict';
import {selectionNeighbors} from '../app/static/space-state.mjs';

test('selected node highlights only its incident groups and documents in all-relations mode',()=>{
  const edges=[{source:'group:x',target:'a'},{source:'a',target:'b'},{source:'b',target:'c'},{source:'d',target:'a'}];
  assert.deepEqual([...selectionNeighbors('a',edges)].sort(),['a','b','d','group:x']);
  assert.deepEqual([...selectionNeighbors('c',edges)].sort(),['b','c']);
  assert.deepEqual([...selectionNeighbors(null,edges)],[]);
});

test('document focus eases from the current pose and does not zoom cumulatively',async()=>{
  const {documentFocus}=await import('../app/static/space-state.mjs');
  const pose={x:0,y:1,z:2,radius:58,yaw:.4,pitch:.2};
  const sample=documentFocus(pose,[10,5,0]);
  assert.deepEqual(sample(0),{x:0,y:1,z:2,radius:58});
  assert.ok(sample(.1).x<1 && sample(.9).x>9);
  assert.equal(sample(.5).x,5);
  const end=sample(1);
  assert.equal(end.x,10);
  assert.ok(end.radius<58);
  assert.deepEqual(documentFocus({...pose,...end},[10,5,0])(1),end);
  assert.equal(documentFocus({...pose,radius:4},[0,0,0])(1).radius,4);
  assert.deepEqual(documentFocus(sample(.4),[0,0,0])(0),sample(.4));
});

test('a category fits every scattered file in a narrow viewport without changing orientation',async()=>{
  const {framePositions,camera}=await import('../app/static/space-state.mjs');
  const from={...camera(),yaw:.6,pitch:.3};
  const pts=[[-10,0,0],[10,2,0],[0,0,-5]];
  const goal=framePositions(pts,from,.5);
  assert.equal(goal.yaw,from.yaw);
  assert.equal(goal.pitch,from.pitch);
  assert.equal(goal.x,0);
  assert.equal(goal.y,1);
  assert.ok(goal.radius>10/(Math.tan(25*Math.PI/180)*.5));
  assert.deepEqual(framePositions([],from,1),from);
});
