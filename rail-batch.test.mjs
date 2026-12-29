import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const code=fs.readFileSync('rail-candidate.js','utf8'),start=code.indexOf('function createRailUpdateBatch('),end=code.indexOf('function ne(){',start);
assert.ok(start>0&&end>start);
const helper=vm.runInNewContext(code.slice(start,end)+';createRailUpdateBatch');
test('Actual compiled batch coalesces notifications and reads every rail before writes',()=>{
 const frames=[],log=[],schedule=helper(f=>frames.push(f)),a=()=>{log.push('read-a');return()=>log.push('write-a')},b=()=>{log.push('read-b');return()=>log.push('write-b')};
 schedule(a);schedule(b);schedule(a);assert.equal(frames.length,1);assert.deepEqual(log,[]);frames.shift()();assert.deepEqual(log,['read-a','read-b','write-a','write-b']);
 schedule(a);assert.equal(frames.length,1);frames.shift()();assert.equal(log.at(-1),'write-a');
});
test('Compiled candidate contains scheduling and preserves original observer fallback',()=>{
 assert.ok(code.includes('g=()=>_ekQueueRailMeasure(_ekMeasureRail)'));
 assert.ok(code.includes('n.addEventListener("scroll",g,{passive:!0})'));
 assert.ok(code.includes('"ResizeObserver"in window?new ResizeObserver(g).observe(n):window.addEventListener("resize",g,{passive:!0}),g()'));
 assert.ok(!code.includes('new ResizeObserver(_ekMeasureRail)'));
});
