export function summarizeTrace(trace) {
  const events=trace?.traceEvents??trace??[];
  if(!Array.isArray(events))throw Error('Trace events unavailable');
  const complete=events.filter(e=>e.ph==='X'&&Number.isFinite(e.ts)&&e.dur>0);
  const taskNames=new Set(['RunTask','ThreadControllerImpl::RunTask']);
  const tasks=complete.filter(e=>taskNames.has(e.name)&&e.dur>=50000).sort((a,b)=>b.dur-a.dur).slice(0,30);
  const interesting=new Set(['FunctionCall','EvaluateScript','v8.evaluateModule','Layout','UpdateLayoutTree','ParseHTML','Paint','MinorGC','MajorGC','V8.CompileCode','EventDispatch','FireAnimationFrame']);
  const clean=e=>({name:e.name,at_us:e.ts,duration_ms:e.dur/1000,args:e.args});
  const cost=new Map(),nodes=new Map();
  for(const e of events){if(e.name!=='ProfileChunk')continue;const d=e.args?.data??{},p=d.cpuProfile??{},prefix=`${e.pid}/${e.tid}/${e.id}/`;
    for(const n of p.nodes??[])nodes.set(prefix+n.id,n.callFrame);
    for(let i=0;i<(p.samples??[]).length;i++){const k=prefix+p.samples[i];cost.set(k,(cost.get(k)??0)+(d.timeDeltas?.[i]??0)/1000);}
  }
  const samples=[...cost].map(([k,self_ms])=>({self_ms,frame:nodes.get(k)})).filter(x=>x.frame?.url).sort((a,b)=>b.self_ms-a.self_ms);
  const byUrl={};for(const x of samples)byUrl[x.frame.url]=(byUrl[x.frame.url]??0)+x.self_ms;
  return {event_count:events.length,long_tasks:tasks.map(t=>({duration_ms:t.dur/1000,at_us:t.ts,thread:{pid:t.pid,tid:t.tid},children:complete.filter(e=>e!==t&&e.pid===t.pid&&e.tid===t.tid&&e.ts>=t.ts&&e.ts+e.dur<=t.ts+t.dur&&interesting.has(e.name)).sort((a,b)=>b.dur-a.dur).slice(0,35).map(clean)})),
    layouts:complete.filter(e=>['Layout','UpdateLayoutTree'].includes(e.name)).sort((a,b)=>b.dur-a.dur).slice(0,35).map(clean),
    top_self_sampled_functions:samples.slice(0,45),self_sampled_by_url:Object.entries(byUrl).sort((a,b)=>b[1]-a[1]),
    note:'Observed trace durations and self CPU samples; nested durations must not be summed. These are not direct simulated TBT attribution.'};
}
