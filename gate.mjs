export function median(values) { const a=[...values].sort((x,y)=>x-y); return a.length%2?a[(a.length-1)/2]:(a[a.length/2-1]+a[a.length/2])/2; }
export function stability(values) {
  if (!values.length || values.some(x=>!Number.isFinite(x)||x<=0)) return {pass:false};
  const mean=values.reduce((s,x)=>s+x,0)/values.length;
  const cv=Math.sqrt(values.reduce((s,x)=>s+(x-mean)**2,0)/values.length)/mean;
  const ratio=Math.max(...values)/Math.min(...values);
  return {pass:cv<=0.10&&ratio<=1.25,cv,max_min_ratio:ratio,min:Math.min(...values),max:Math.max(...values)};
}
export function decide(rows) {
  if(rows.length!==20) return {eligible:false,reason:'Requires five complete baseline/candidate pairs on BOTH devices'};
  const groups={},improvements=[];
  for (const device of ['mobile','desktop']) {
    const a=rows.filter(r=>r.device===device&&r.variant==='baseline'),b=rows.filter(r=>r.device===device&&r.variant==='candidate');
    if(a.length!==5||b.length!==5) return {eligible:false,reason:'Unbalanced or missing device/variant'};
    for (const pair of [1,2,3,4,5]) if(a.filter(x=>x.pair===pair).length!==1||b.filter(x=>x.pair===pair).length!==1) return {eligible:false,reason:'Duplicate or missing pair'};
    if([...a,...b].some(r=>!['lcp','tbt','cls','benchmark'].every(k=>Number.isFinite(r[k]))||r.lcp<=0||r.tbt<0||r.cls<0||r.source_verified!==true||r.errors?.length)) return {eligible:false,reason:'Invalid metrics/source or failed run'};
    const s=stability([...a,...b].map(r=>r.benchmark));
    if(!s.pass) return {eligible:false,reason:'Actual Lighthouse benchmark instability',device,stability:s};
    const summarize=rs=>Object.fromEntries(['score','lcp','tbt','cls','benchmark'].map(k=>[k,{median:median(rs.map(r=>r[k])),min:Math.min(...rs.map(r=>r[k])),max:Math.max(...rs.map(r=>r[k]))}]));
    groups[device]={baseline:summarize(a),candidate:summarize(b),benchmark_stability:s};
    const x=groups[device].baseline,y=groups[device].candidate;
    if(y.lcp.median>x.lcp.median||y.tbt.median>x.tbt.median||y.cls.median>x.cls.median+0.005||y.cls.max>0.1) return {eligible:false,reason:'Median LCP/TBT or CLS regression',device,groups};
    for(const pair of [1,2,3,4,5]) {
      const old=a.find(r=>r.pair===pair),next=b.find(r=>r.pair===pair);
      if(Math.max(old.benchmark,next.benchmark)/Math.min(old.benchmark,next.benchmark)>1.20) return {eligible:false,reason:'Paired benchmark drift',device,pair,groups};
      if(next.lcp>old.lcp*1.05||next.cls>old.cls+0.005) return {eligible:false,reason:'Individual pair LCP/CLS regression',device,pair,groups};
    }
    const allTbtBetter=a.every(old=>b.find(r=>r.pair===old.pair).tbt<old.tbt);
    if(allTbtBetter&&y.tbt.median<=x.tbt.median*0.95&&x.tbt.median-y.tbt.median>=10) improvements.push(device);
  }
  return {eligible:improvements.length>0,reason:improvements.length?'Repeatable TBT benefit with no median LCP/TBT regression on either device':'No repeatable, meaningful TBT benefit',improvements,groups};
}
