import test from 'node:test';
import assert from 'node:assert/strict';
import initSqlJs from 'sql.js';
import {preset,runRehearsal,normalizeProject,compareRuns} from '../site/schema-step/engine.mjs';
const SQL=await initSqlJs();

test('pinned comparison identifies resolved and newly failing cross-version checks',()=>{
  const gap=runRehearsal(SQL,preset('sync-gap')),safe=runRehearsal(SQL,preset('safe'));
  assert.equal(compareRuns(gap,safe).resolved,2);
  assert.equal(compareRuns(safe,gap).regressed,2);
  assert.equal(compareRuns(gap,gap).changed,0);
});

test('sync gap is visible only when app versions exchange writes',()=>{
  const r=runRehearsal(SQL,preset('sync-gap'));
  assert.deepEqual(r.stages.map(s=>s.status),['pass','pass','fail','pass']);
  const failed=r.stages[2].tests.filter(t=>t.status==='fail');
  assert.deepEqual(failed.map(t=>t.key),['oldNew','newOld']);
  assert.notDeepEqual(failed[0].actual,failed[0].expected);
  assert.ok(r.stages[2].schema[0].columns.includes('display_name'));
});
test('staged sync passes and immediate rename breaks old clients',()=>{
  assert.ok(runRehearsal(SQL,preset('safe')).stages.every(s=>s.status==='pass'));
  const renamed=runRehearsal(SQL,preset('rename'));
  assert.equal(renamed.stages[1].status,'fail');assert.match(renamed.stages[1].tests[0].error,/no such column/);
});
test('migration errors stop later stages',()=>{
  const p=preset();p.expand='ALTER TABLE missing ADD COLUMN x TEXT;';
  const r=runRehearsal(SQL,p);assert.deepEqual(r.stages.map(s=>s.status),['pass','fail','skip','skip']);
  assert.match(r.stages[1].error,/no such table/);
});
test('bad inputs and missing result columns are rejected',()=>{
  assert.throws(()=>normalizeProject({}),/SQL/);
  const p=preset();p.oldRead='SELECT id, name FROM users';assert.throws(()=>runRehearsal(SQL,p),/id, value/);
});
test('user SQL changes actual comparison results',()=>{
  const p=preset('safe');p.backfill="UPDATE users SET display_name = '잘못된 값';";
  const r=runRehearsal(SQL,p);assert.equal(r.stages[2].status,'fail');
  assert.equal(r.stages[2].tests.find(t=>t.key==='newRead').status,'fail');
});
