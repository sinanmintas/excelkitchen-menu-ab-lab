import test from 'node:test';
import assert from 'node:assert/strict';
import {summarizeTrace} from './trace-summary.mjs';
test('Task children require same thread and full containment',()=>{
 const e=(name,ts,dur,tid=1)=>({ph:'X',name,ts,dur,pid:1,tid,args:{}});
 const s=summarizeTrace({traceEvents:[e('RunTask',0,100000),e('FunctionCall',1,80000),e('Layout',2,20000),e('EvaluateScript',1,30000,2),e('ParseHTML',90000,20000)]});
 assert.equal(s.long_tasks.length,1);assert.deepEqual(s.long_tasks[0].children.map(x=>x.name),['FunctionCall','Layout']);assert.equal(s.long_tasks[0].duration_ms,100);
});
test('CPU sample costs remain self time and use profile namespace',()=>{
 const e=(id,url,delta)=>({name:'ProfileChunk',pid:1,tid:1,id,args:{data:{cpuProfile:{nodes:[{id:2,callFrame:{url,functionName:'x'}}],samples:[2]},timeDeltas:[delta]}}});
 const s=summarizeTrace([e('a','first.js',2000),e('b','second.js',3000)]);assert.deepEqual(s.self_sampled_by_url,[['second.js',3],['first.js',2]]);
});
